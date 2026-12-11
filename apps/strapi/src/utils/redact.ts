/**
 * Email addresses out of text that goes to logs or to stored errors (SMTP and
 * provider answers quote the recipient: `550 <ada@example.com>: rejected`,
 * `PUT /contacts/ada%40example.com answered 400`). Plain and URL-encoded
 * forms alike become `[address]`.
 */
const ADDRESS = /[^\s<>()"',;:/?=&]+(?:@|%40)[^\s<>()"',;:/?=&]+\.[^\s<>()"',;:/?=&]+/gi;

export const redactEmails = (text: string): string => text.replace(ADDRESS, '[address]');

/** An error's message with addresses removed, for a log line. */
export const errorText = (error: unknown): string => redactEmails(error instanceof Error ? error.message : String(error));
