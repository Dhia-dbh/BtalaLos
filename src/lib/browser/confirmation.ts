/**
 * Text a portal shows once an application went through. Shared by portal runs
 * and the tracker extension (extension/tracker/lib.js keeps a copy, checked by
 * src/lib/tracker-extension.test.ts).
 */
export const SUBMISSION_CONFIRMED = /\b(application (has been |was |successfully )?(submitted|received|sent)|thank you for (applying|your application)|bewerbung.{0,40}(eingegangen|erfolgreich)|candidature.{0,40}(envoyée|reçue))\b/i;
