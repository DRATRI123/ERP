# GST rules and assumptions

The engine implements GST the way the server ERP does (`backend/app/modules/gst/tax.py`). These
are the rules and the assumptions behind them. **Have a tax professional review them for your
business before relying on the app for filing.** Rates and rules change by notification; the
rate list is data (the `tax_rates` table, changed with the engine's `tax_rate.upsert`; there is no screen for it yet), not code.

## Implemented

| Rule | Implementation |
|---|---|
| Place of supply | The customer's state (from GSTIN when given, else their state field); walk-in customers default to the business's state. The engine accepts a per-document override (`place_of_supply`); the bill screen does not offer it yet. |
| Intra-state | CGST + SGST, each half of the rate. In UTs without a legislature (04, 26, 31, 35, 38) the second half is labelled UTGST. |
| Inter-state, exports (96), SEZ / other territory (97) | IGST at the full rate. |
| Inclusive prices | Tax extracted so that the line total equals the entered amount exactly; the taxable value absorbs the paisa rounding; CGST = SGST. |
| Exclusive prices | Tax added on top. |
| Rounding | Each tax amount rounded per line to the paisa, half away from zero; bill total optionally rounded to the rupee with a separate round-off line posted to account 4900. |
| Cess | Ad-valorem cess on the same taxable value; specific (per-unit) cess is **not** implemented. |
| Exempt / nil-rated / non-GST / zero-rated | No tax on the line; reported separately in GST summary. Zero-rated supplies under LUT only — IGST-paid exports are **not** modelled. |
| Unregistered and composition sellers | Issue a *Bill of Supply* without GST. Composition tax payable on turnover is **not** computed. |
| Input tax credit | Purchase GST posted to input-tax accounts (1300–1330) for regular registrations only. ITC eligibility/blocked credits (section 17(5)) are **not** evaluated. |
| Credit / debit notes | Carry their own lines and tax and post the reverse of a sale/purchase (output/input tax, stock back in/out). Time limits for issuing credit notes are **not** enforced. |
| Invoice numbers | Unique per business, document type and financial year (April–March by default; configurable start month); max 16 characters is the user's responsibility when choosing a format. |
| GSTIN | Format and check digit validated; the GSTIN's state must match the chosen state; PAN must match characters 3–12. Registration status is **not** checked online. |

## Not implemented (needs government systems or more rules)

- E-invoicing (IRN/QR from the IRP) and e-way bills.
- Reverse charge mechanism.
- TDS/TCS.
- GSTR-1/3B JSON export (reports give the figures; filing is done on the portal).
- Specific-rate cess, compensation cess on per-unit basis.

## Labels printed

Tax Invoice (registered seller charging GST), Bill of Supply (no GST), Credit Note (Sales Return),
Debit Note (Purchase Return), Estimate, Quotation, Proforma Invoice, Delivery Challan, Purchase Bill,
Purchase Order. Hindi and Gujarati titles are printed
alongside the English one; translations should be reviewed by a native speaker.
