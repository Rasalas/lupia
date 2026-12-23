import { tr } from '../locale'
import { useEffect, useRef, useState } from 'react'
import type { PasswordAnswer } from '../pdf/import'
import { Icon } from './icons'

interface Props {
  name: string
  wrong: boolean
  canRemember: boolean
  /** Called once with the password, or null when the user skips the file. */
  onAnswer: (answer: PasswordAnswer) => void
}

export function PasswordDialog({ name, wrong, canRemember, onAnswer }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [remember, setRemember] = useState(false)
  const [password, setPassword] = useState('')
  // After submitting, the dialog stays up until the app replaces or removes it.
  const [busy, setBusy] = useState(false)
  const answered = useRef(false)

  useEffect(() => {
    dialog.current!.showModal()
  }, [])

  const answer = (value: string | null) => {
    if (answered.current) return
    answered.current = true
    setBusy(value !== null)
    onAnswer(value === null ? null : {password:value, remember})
  }

  return (
    <dialog ref={dialog} className="dialog password" onClose={() => answer(null)} onCancel={(e) => {
        if (busy) e.preventDefault()
      }} aria-labelledby="password-title">
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (password) answer(password)
        }}
      >
        <h2 id="password-title">{tr("Passwort eingeben")}</h2>
        <p>{tr("„")}{name}{tr("“ ist passwortgeschützt. Gib das Passwort ein, um die Datei zu öffnen.")}</p>
        <input
          type="password"
          name="pdf-password"
          aria-label={tr("Passwort")}
          aria-invalid={wrong}
          aria-describedby={wrong ? 'password-error' : undefined}
          autoComplete="off"
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus
          disabled={busy}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {wrong ? (
          <p id="password-error" className="password-error" role="alert">
            {tr("Das Passwort stimmt nicht. Versuch es noch einmal.")}
          </p>
        ) : null}
        {canRemember && <label className="remember-password">
          <input type="checkbox" checked={remember} disabled={busy} onChange={event=>setRemember(event.target.checked)}/>
          {tr("Für dieses Fenster merken und bei anderen Dateien probieren")}
        </label>}
        <p>{tr("Änderungen an geschützten Dateien werden nicht automatisch als Entwurf gespeichert.")}</p>
        <div className="dialog-actions">
          <span />
          <button type="button" className="button" disabled={busy} onClick={() => dialog.current!.close()}>
            <Icon name="close" width={15} />
            {tr("Überspringen")}
          </button>
          <button type="submit" className="button is-primary" disabled={!password || busy}>
            <Icon name="unlock" width={15} />
            {tr("Öffnen")}
          </button>
        </div>
      </form>
    </dialog>
  )
}
