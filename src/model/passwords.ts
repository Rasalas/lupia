/** Passwords remembered in this window, newest first. Few, since 7z needs about a second for each. */
export const recentPasswords = (passwords?: Map<string, string>) =>
  [...new Set([...(passwords?.values() ?? [])].reverse())].slice(0, 3)

/** Moves the password to the end, where `recentPasswords` looks first. */
export function rememberPassword(passwords: Map<string, string> | undefined, key: string, password: string) {
  passwords?.delete(key)
  passwords?.set(key, password)
}
