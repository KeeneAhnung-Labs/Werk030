// Message text goes into a GitHub comment: wrap every @mention in backticks so it cannot ping a person or team.
// Handles @user, @org/team and "@" followed by a word at any position; leaves emails alone.
export function neutraliseMentions(text: string): string {
  return text.replace(/(^|[^\w`])@([A-Za-z0-9][A-Za-z0-9_-]*(?:\/[A-Za-z0-9_-]+)?)/g, '$1`@$2`')
}
