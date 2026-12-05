# Product backlog and acceptance criteria

## Organizer
- As an organizer, I can create an event with a venue, date, description and ticket tiers.
- As an organizer, I can publish or unpublish my event.
- As an organizer, I can see my events, confirmed bookings and gross booking value.
- Acceptance: organizer routes reject attendees and staff; organizers only manage their own events.

## Attendee
- As an attendee, I can register, log in and browse published events.
- As an attendee, I can search events and book up to ten tickets per request.
- As an attendee, I can view booking references and ticket tokens.
- As an attendee, I can cancel a confirmed booking and receive a refund according to the policy.
- As an attendee, I can join a waitlist when a ticket tier is sold out.
- Acceptance: concurrent bookings cannot sell more seats than capacity; mock payment never moves real money.

## Staff
- As staff, I can validate a signed ticket at the door.
- Acceptance: invalid, cancelled and already-used tickets are rejected; a valid ticket is accepted only once.

## Definition of done
- Input is validated on the server.
- Private routes enforce authentication and role authorization.
- Errors return consistent JSON.
- Relevant tests pass.
- AI prompts, generated code, defects and corrections are recorded in `docs/ai-log.md`.
