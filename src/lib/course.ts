// The free PageStack course: a sign-up (the newsletter block, set to "The PageStack course") makes
// or updates the contact in Stack and adds the tag pagestack-course. That tag starts the Stack
// workflow "H · Developer setup course", which sends the five lessons. Nothing here sends email.
import { STACK } from './stack-ids.ts';
import { stack } from './stack-api.ts';

export const COURSE_TAGS = ['pagestack-course', 'pagestack-source-course'];

/** Returns the Stack contact id. Throws if Stack refuses. */
export async function joinCourse(token: string, { email, firstName, page }: { email: string; firstName: string; page: string }): Promise<string> {
  let source = 'pagestack.dev course';
  try { const q = new URL(page).searchParams.get('utm_source'); if (q) source = `course (${q.slice(0, 60)})`; } catch {}
  const up = await stack(token, 'POST', '/contacts/upsert', {
    locationId: STACK.locationId, email, firstName: firstName || undefined, source,
  });
  const contactId: string = up.contact?.id;
  if (!contactId) throw new Error('upsert returned no contact id');
  await stack(token, 'POST', `/contacts/${contactId}/tags`, { tags: COURSE_TAGS });
  return contactId;
}
