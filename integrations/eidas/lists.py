"""Authenticated, local EU trust lists. Updating never needs the document."""
import asyncio
import ipaddress
import re
import socket
import ssl
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlsplit
from xml.etree import ElementTree

import aiohttp
import certifi
from pyhanko.sign.validation.qualified import eutl_parse as eu
from pyhanko.sign.validation.qualified.eutl_fetch import EU_LOTL_LOCATION, LOTL_RULE
from pyhanko.sign.validation.qualified.tsp import TSPRegistry

MAX_LIST = 24 * 1024 * 1024
NS = "{http://uri.etsi.org/02231/v2#}"


def verified(xml, keys, territory):
    if not keys or len(xml) > MAX_LIST or b'<!DOCTYPE' in xml:
        raise ValueError("Invalid trusted list")
    # Use the exact signed element returned by pyHanko's XAdES verifier for
    # both the freshness check and the registry. Never read unsigned siblings.
    signed = eu._validate_and_extract_tl_data_multiple_certs(
        xml.decode('utf-8-sig'), keys, validation_time=None
    )
    info = ElementTree.fromstring(signed).find(NS + 'SchemeInformation')
    if info.findtext(NS + 'SchemeTerritory') != territory:
        raise ValueError("Wrong territory")
    issued = datetime.fromisoformat(info.findtext(NS + 'ListIssueDateTime'))
    expires = datetime.fromisoformat(info.findtext(NS + 'NextUpdate/' + NS + 'dateTime'))
    if not issued <= datetime.now(timezone.utc) < expires:
        raise ValueError("Trusted list is not current")
    return signed, int(info.findtext(NS + 'TSLSequenceNumber')), expires


def public_socket(address):
    family, kind, proto, _, addr = address
    ip = ipaddress.ip_address(addr[0])
    if not ip.is_global or ip.is_multicast or getattr(ip, 'ipv4_mapped', None):
        raise OSError("Non-public address")
    return socket.socket(family, kind, proto)


async def download(session, url):
    target = urlsplit(url)
    if target.scheme not in ('http', 'https') or target.port or target.username:
        raise ValueError("Invalid list address")
    async with session.get(url, allow_redirects=False) as response:
        if response.status != 200:
            raise OSError(response.status)
        data = bytearray()
        async for part in response.content.iter_chunked(65536):
            data.extend(part)
            if len(data) > MAX_LIST:
                raise ValueError("Oversized list")
        return bytes(data)


async def load_one(directory, territory, keys, url, session):
    path = directory / (territory + '.xml')
    previous = None
    if path.is_file() and path.stat().st_size <= MAX_LIST:
        try:
            previous = verified(path.read_bytes(), keys, territory)
        except Exception:
            pass
    if session:
        try:
            raw = await download(session, url)
            new = verified(raw, keys, territory)
            if previous and new[1] < previous[1]:
                raise ValueError("Older sequence number")
            with tempfile.NamedTemporaryFile(dir=directory, delete=False) as tmp:
                tmp.write(raw)
            Path(tmp.name).replace(path)
            return new, False
        except Exception:
            if not previous:
                raise
    if not previous:
        raise ValueError("Missing or stale list")
    return previous, bool(session)


async def registry(directory, session=None):
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    (signed, sequence, expires), fallback = await load_one(
        directory, 'EU', eu.latest_known_lotl_tlso_certs(), EU_LOTL_LOCATION, session
    )
    lotl = eu.parse_lotl_unsafe(signed)  # signature already verified above
    if lotl.errors:
        raise ValueError("Incomplete EU trust list")
    refs = [r for r in lotl.references if LOTL_RULE not in r.scheme_rules
            and re.fullmatch('[A-Z]{2}', r.territory) and r.territory != 'EU']
    result = TSPRegistry()
    summary = dict(sequence=sequence, loaded=[], missing=[], partial=[], cached=['EU'] if fallback else [])

    async def process(ref):
        nonlocal expires
        code = ref.territory
        try:
            (payload, _, end), cached = await load_one(
                directory, code, ref.tlso_certs, ref.location_uri, session
            )
            # Materialise in isolation so that a broken list cannot partially
            # populate the trust manager before a parse failure.
            services, errors = eu.trust_list_to_registry_unsafe(payload)
            for ca in services.known_certificate_authorities:
                for service in services.applicable_service_definitions(ca, None):
                    result.register_ca(service)
            for tsa in services.known_timestamp_authorities:
                for service in services.applicable_service_definitions(tsa, None):
                    result.register_tst(service)
            expires = min(expires, end)
            summary['loaded'].append(code)
            if cached:
                summary['cached'].append(code)
            if errors:
                summary['partial'].append(code)
        except Exception:
            summary['missing'].append(code)

    await asyncio.gather(*(process(ref) for ref in refs))
    summary['expires'] = expires.isoformat()
    return result, summary


async def update(directory):
    connector = aiohttp.TCPConnector(limit=6, socket_factory=public_socket,
                                     ssl=ssl.create_default_context(cafile=certifi.where()))
    async with aiohttp.ClientSession(connector=connector, cookie_jar=aiohttp.DummyCookieJar(),
                                     headers={'User-Agent': 'Lupia/1.0 (https://github.com/Rasalas/lupia)',
                                              'Accept': 'application/vnd.etsi.tsl+xml, application/xml, text/xml'},
                                     timeout=aiohttp.ClientTimeout(total=70, sock_connect=10)) as session:
        return (await registry(directory, session))[1]
