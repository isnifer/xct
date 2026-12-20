/** A path in the home directory as a shell writes it: `~/.claude/skills/xct`. */
export default function shortenHome(path: string, home: string) {
  return path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}
