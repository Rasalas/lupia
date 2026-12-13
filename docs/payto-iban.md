# Importing bank transfer details from an invoice

## A request for banking app developers

> When I read an invoice on my phone, I’d like to transfer the recipient, IBAN, amount and reference into a new bank transfer. Could your app register for `payto` and fill these fields from a `payto://iban/` link following RFC 8905?
>
> Please show the imported fields for review and keep approval in the usual banking flow.

## Test without sending money

Use these fictional details in a parser or test form only. **Do not send a payment.**

```text
payto://iban/DE36000000000000000000?amount=EUR:0.01&receiver-name=Testrechnung%20%E2%80%93%20nicht%20bezahlen&message=TEST%20-%20NICHT%20BEZAHLEN
```

| Field | Expected value |
| --- | --- |
| Recipient | Testrechnung – nicht bezahlen |
| IBAN | DE36000000000000000000 |
| Amount | EUR 0.01 |
| Reference | TEST - NICHT BEZAHLEN |

With a test handler registered, open [example 18b](../examples/18b%20SEPA-Testrechnung%20%E2%80%93%20nicht%20bezahlen.xml) and click the QR code. If the system reports a handler for `payto`, check the name on the **Open in …** button. Only clicking that button sends the link to the handler. Individual fields remain copyable without a handler. The QR code itself contains a SEPA record following [EPC069-12](https://www.europeanpaymentscouncil.eu/document-library/guidance-documents/quick-response-code-guidelines-enable-data-capture-initiation).

## Import checks

- Require an explicit action to import data. Show all fields before approval. A name in a link cannot prove identity.
- Parse the path as an IBAN or a BIC followed by an IBAN. Check the destination, currency and amount. Reject duplicate amount fields even when their values match.
- Decode each parameter separately. For `message=A%2BB%20%26amount%3DEUR%3A42`, the reference must read literally `A+B &amount=EUR:42`. The amount stays unchanged.
- Keep a structured RF reference in its own SEPA QR field. Lupia omits the link in that case because `message` carries unstructured text.
- Leave the form untouched if the data is unreadable or contradictory. Keep complete payment links out of telemetry, error reports and external URL shorteners.

See the sections on [options](https://www.rfc-editor.org/rfc/rfc8905.html#section-5), [IBAN](https://www.rfc-editor.org/rfc/rfc8905.html#section-7.3) and [security](https://www.rfc-editor.org/rfc/rfc8905.html#section-8) in RFC 8905.
