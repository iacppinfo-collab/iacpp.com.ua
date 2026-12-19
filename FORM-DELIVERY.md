# Form delivery

Contact (including course enquiries), membership and partnership forms share one provider. The direct email alternative is `iacpp.info@gmail.com`. No mailbox password or private API key belongs in this static website.

## Activation

1. Create a form at https://app.web3forms.com/ and verify the destination `iacpp.info@gmail.com`. Enable email notifications. Confirm the association approves the processor and select the retention period **before** receiving data (7 days recommended; default 3 years). Changing retention does not update existing records.
2. Put only the public form Access Key (Form ID) in the `content` of the `web3forms-access-key` meta tag in `index.html`. Never use a login code, secret API token or mailbox password. The key identifies the notification recipient; the direct email link does not configure it.
3. Run the local checks below. Publish only on the owner's instruction. An empty key keeps the previous FormSubmit integration. A configured key selects only Web3Forms; a failure never resubmits to the other service.

Tests intercept all submission requests locally. Do not send a real application or perform a delivery test without specific permission.

## Delivery states

- A successful HTTP status and an explicit `success: true` response are required for acceptance confirmation. FormSubmit also uses `success: "true"`.
- Acceptance by a provider is not a guarantee of delivery to the recipient's inbox. The site does not claim inbox delivery.
- An activation or verification response is shown separately, not as success.
- Web3Forms uses a JSON POST and the email field for replies. FormSubmit uses a URL-encoded POST. Both request JSON responses.
- After 12 seconds, the form shows a waiting message. It allows 30 seconds for Web3Forms or 135 seconds for FormSubmit.
- Rejections, rate limits, missing or unrecognized confirmations and timeouts retain entered values and provide a prefilled email link with the recipient address. HTTP 408 and 5xx responses do not rule out delivery, so the form warns against duplicates.
- A missing confirmation does not establish whether a request arrived. The site warns about duplicates and never retries automatically.
- Pending requests remain locked while changing languages or navigating between sections.

## Privacy and spam

The request includes the form values, email routing fields and canonical public page URL. Local filesystem paths and unrelated URL parameters are not included. Drafts and delivery status are held in memory, not browser storage. The contact form identifies the selected processor and warns against including medical data or confidential client information.

A honeypot is included. The integration does not disable the provider's spam controls or configure automatic replies. Browser-side controls cannot replace provider-side spam prevention.

FormSubmit documents retention of submissions for 30 days. See the current provider documentation and privacy policy before changing how sensitive information is collected.

- https://docs.web3forms.com/getting-started/api-reference
- https://web3forms.com/privacy
- https://formsubmit.co/documentation
- https://formsubmit.co/ajax-documentation
- https://formsubmit.co/help
- https://formsubmit.co/privacy.pdf

## Verification

Run `tests/site-smoke.cjs` and `tests/form-delivery.cjs` with Playwright available. Set `PLAYWRIGHT_MODULE` to an absolute module path when needed. Both suites mock submission requests and must not send applications to the live service.
