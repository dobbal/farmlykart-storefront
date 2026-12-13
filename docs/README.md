# FarmlyKart Documentation

| Document | Description |
|---|---|
| [DEPLOYMENT_GUIDE.md](../DEPLOYMENT_GUIDE.md) | Production deployment (Vercel, Docker, Cloud Run), security architecture, legal compliance, and delivery partner integration |
| [PRD.md](PRD.md) | Full product requirements: features, delivery partner logistics, data model, order flow, UPI payment, architecture |
| [SETUP.md](SETUP.md) | Step-by-step setup guide: Supabase, environment variables, Google Sheets, delivery partner configurations, payments |
| [GOOGLE_SHEET_REFERENCE.md](GOOGLE_SHEET_REFERENCE.md) | Google Sheet column reference, Apps Script code, image hosting, sync API |

## Quick Links

- **Change admin password:** Supabase SQL Editor → `UPDATE admin_config SET admin_password = 'newpassword' WHERE id = 1;`
- **Admin panel:** `/admin/login`
- **Delivery Partner Dispatch:** Admin → Orders → Click "Dispatch Delivery Partner" (Shadowfax, Porter, Dunzo, Borzo, Kisan Fleet)
- **Handover OTP Verification:** Admin → Orders → Click "Verify OTP & Deliver"
- **Sync products:** Admin → Products → Sync from Sheet
- **Export orders:** Admin → Orders → Export CSV
- **Order email:** Admin → Orders → expand an order → Email Store (requires store email configured)
- **Order tracking:** `/track/:orderId` (requires registered mobile number verification)
- **Legal Compliance & Grievance:** `/compliance`, `/privacy`, `/terms`, `/returns`, `/shipping`
