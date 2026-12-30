# Branded KOL links

Operators can create a KOL campaign in `/admin/kols`. Enter a code such as
`HeyZing` in the custom referral field. The campaign workspace provides copy
buttons for `/ref/HeyZing` and `/?ref=HeyZing`. The existing `/r/heyzing`
link remains valid. Codes resolve without regard to case and preserve the
operator's spelling for display. Create separate codes for each placement.

All three URLs use the existing KOL link record and redirect to the invite
experience. The first eligible link sets a signed, HttpOnly cookie for 30 days.
Signing in with a newly created PerpsX account binds that first touch on the
server. Existing accounts retain their original attribution. A later link may
show a different inviter in the welcome screen without changing the first
touch. The browser cookie is needed until registration. The account record
persists across devices afterward.

The root query format also supports existing Rewards codes. When a code exists
in both systems, the Rewards link takes precedence. Use the explicit
`/ref/` URL for that KOL link. New KOL codes are checked against existing
Rewards codes. If the resolver is temporarily unavailable, the homepage loads
with the original query intact. The explicit `/ref/` link can be retried.

The KOL code never changes the Polymarket builder address or fee consent.
Trading figures labeled as verified use matched builder receipts. Browser
activity is labeled separately. Click requests can include repeat visits and
bots. Funding coverage is unavailable where settlement evidence is missing.
Affiliate commissions require the existing approved rules and verified revenue.

Migration 25 adds a display spelling to existing links. Existing canonical
codes and attribution records are retained. Apply the normal application
database migrations before relying on the new dashboard fields.
