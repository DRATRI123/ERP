/**
 * App screen language: English, Hindi or Gujarati. Each entry is [English, Hindi, Gujarati];
 * `{name}` placeholders are filled by `translate`. Screens not yet covered stay in English
 * (see docs/mobile/README.md). Translations should be reviewed by native speakers.
 */
import type { DocType } from '../models/types';

export type UiLang = 'en' | 'hi' | 'gu';

export const UI_LANG_NAMES: Record<UiLang, string> = { en: 'English', hi: 'हिन्दी', gu: 'ગુજરાતી' };

type Entry = readonly [en: string, hi: string, gu: string];

const S = {
  // tabs and navigation
  'tab.home': ['Home', 'होम', 'હોમ'],
  'tab.billing': ['Billing', 'बिलिंग', 'બિલિંગ'],
  'tab.products': ['Products', 'सामान', 'માલ'],
  'tab.reports': ['Reports', 'रिपोर्ट', 'રિપોર્ટ'],
  'tab.settings': ['Settings', 'सेटिंग', 'સેટિંગ'],
  'fab.createBill': ['Create bill', 'बिल बनाएँ', 'બિલ બનાવો'],

  // common
  'common.cancel': ['Cancel', 'रद्द करें', 'રદ કરો'],
  'common.ok': ['OK', 'ठीक है', 'બરાબર'],
  'common.remove': ['Remove', 'हटाएँ', 'કાઢો'],
  'common.change': ['Change', 'बदलें', 'બદલો'],
  'common.scan': ['Scan', 'स्कैन', 'સ્કેન'],
  'common.import': ['Import', 'इम्पोर्ट', 'ઇમ્પોર્ટ'],
  'common.notes': ['Notes', 'नोट', 'નોંધ'],
  'common.save': ['Save', 'सेव करें', 'સેવ કરો'],
  'common.seeAll': ['See all', 'सब देखें', 'બધું જુઓ'],
  'common.loadingMore': ['Loading more…', 'और लोड हो रहा है…', 'વધુ લોડ થઈ રહ્યું છે…'],
  'common.optional': ['optional', 'वैकल्पिक', 'વૈકલ્પિક'],
  'common.name': ['Name', 'नाम', 'નામ'],
  'common.phone': ['Phone', 'फ़ोन', 'ફોન'],
  'common.date': ['Date', 'तारीख़', 'તારીખ'],
  'common.invalidDate': ['Invalid date', 'ग़लत तारीख़', 'ખોટી તારીખ'],
  'common.invalidRange': ['Invalid range', 'ग़लत अवधि', 'ખોટો સમયગાળો'],
  'common.customer': ['Customer', 'ग्राहक', 'ગ્રાહક'],
  'common.supplier': ['Supplier', 'सप्लायर', 'સપ્લાયર'],
  'common.customers': ['Customers', 'ग्राहक', 'ગ્રાહકો'],
  'common.suppliers': ['Suppliers', 'सप्लायर', 'સપ્લાયરો'],
  'common.payments': ['Payments', 'भुगतान', 'ચુકવણી'],
  'common.expenses': ['Expenses', 'ख़र्च', 'ખર્ચ'],
  'common.items': ['Items', 'सामान', 'વસ્તુઓ'],
  'common.scanFailed': ['Scan failed', 'स्कैन नहीं हुआ', 'સ્કેન થયું નહીં'],

  // money words
  'money.subtotal': ['Subtotal', 'उप-योग', 'પેટા સરવાળો'],
  'money.discount': ['Discount', 'छूट', 'વળતર'],
  'money.charges': ['Charges', 'अन्य शुल्क', 'અન્ય ચાર્જ'],
  'money.taxable': ['Taxable value', 'कर योग्य मूल्य', 'કરપાત્ર કિંમત'],
  'money.cess': ['Cess', 'सेस', 'સેસ'],
  'money.roundOff': ['Round off', 'राउंड ऑफ़', 'રાઉન્ડ ઓફ'],
  'money.total': ['Total', 'कुल', 'કુલ'],
  'money.paid': ['Paid', 'चुकाया', 'ચૂકવ્યું'],
  'money.paidAmount': ['Paid {amount}', 'चुकाया {amount}', 'ચૂકવ્યું {amount}'],
  'money.dueAmount': ['Due {amount}', 'बाकी {amount}', 'બાકી {amount}'],
  'money.dueBy': ['Due by {date}', '{date} तक देय', '{date} સુધીમાં ચૂકવવાનું'],

  // status
  'status.cancelled': ['Cancelled', 'रद्द', 'રદ'],
  'status.paid': ['Paid', 'चुकता', 'ચૂકતે'],
  'status.partial': ['Part paid', 'आंशिक भुगतान', 'આંશિક ચૂકવણી'],
  'status.unpaid': ['Unpaid', 'बाकी', 'બાકી'],

  // date ranges
  'range.today': ['Today', 'आज', 'આજે'],
  'range.yesterday': ['Yesterday', 'कल', 'ગઈકાલે'],
  'range.last7': ['Last 7 days', 'पिछले 7 दिन', 'છેલ્લા 7 દિવસ'],
  'range.last30': ['Last 30 days', 'पिछले 30 दिन', 'છેલ્લા 30 દિવસ'],
  'range.thisMonth': ['This month', 'इस महीने', 'આ મહિને'],
  'range.prevMonth': ['Previous month', 'पिछला महीना', 'ગયો મહિનો'],
  'range.custom': ['Custom', 'अपनी तारीख़ें', 'પોતાની તારીખો'],
  'range.from': ['From (YYYY-MM-DD)', 'से (YYYY-MM-DD)', 'થી (YYYY-MM-DD)'],
  'range.to': ['To', 'तक', 'સુધી'],

  // home
  'home.notGst': ['Not GST registered', 'GST पंजीकृत नहीं', 'GST નોંધાયેલ નથી'],
  'home.revenue': ['Revenue (billed)', 'बिक्री (बिल की गई)', 'વેચાણ (બિલ કરેલું)'],
  'home.revenueHint': ['{count} invoices · excl. GST {amount}', '{count} बिल · GST के बिना {amount}', '{count} બિલ · GST વગર {amount}'],
  'home.collections': ['Collections (received)', 'वसूली (मिली रकम)', 'વસૂલાત (મળેલી રકમ)'],
  'home.collectionsHint': ['Payments recorded', 'दर्ज किए गए भुगतान', 'નોંધાયેલી ચુકવણી'],
  'home.profit': ['Profit estimate', 'अनुमानित मुनाफ़ा', 'અંદાજિત નફો'],
  'home.profitHint': ['Sales − cost of goods − expenses', 'बिक्री − माल की लागत − ख़र्च', 'વેચાણ − માલની કિંમત − ખર્ચ'],
  'home.receivables': ['Customers owe you', 'ग्राहकों से लेना', 'ગ્રાહકો પાસેથી લેવાના'],
  'home.overdue': ['{amount} overdue', '{amount} समय से ज़्यादा बाकी', '{amount} મુદત વીતી'],
  'home.nothingOverdue': ['Nothing overdue', 'कुछ भी देर से बाकी नहीं', 'કંઈ મુદત વીત્યું નથી'],
  'home.payables': ['You owe suppliers', 'सप्लायरों को देना', 'સપ્લાયરોને આપવાના'],
  'home.last6': ['Last 6 months', 'पिछले 6 महीने', 'છેલ્લા 6 મહિના'],
  'home.sales': ['Sales', 'बिक्री', 'વેચાણ'],
  'home.purchasesExpenses': ['Purchases + expenses', 'ख़रीद + ख़र्च', 'ખરીદી + ખર્ચ'],
  'home.recentInvoices': ['Recent invoices', 'हाल के बिल', 'તાજેતરનાં બિલ'],
  'home.allBills': ['All bills', 'सभी बिल', 'બધાં બિલ'],
  'home.noInvoices': ['No invoices yet', 'अभी कोई बिल नहीं', 'હજી કોઈ બિલ નથી'],
  'home.noInvoicesHint': ['Tap Create bill to make your first invoice.', 'पहला बिल बनाने के लिए "बिल बनाएँ" दबाएँ।', 'પહેલું બિલ બનાવવા "બિલ બનાવો" દબાવો.'],
  'home.lowStock': ['Low stock', 'कम स्टॉक', 'ઓછો સ્ટોક'],
  'home.min': ['min {qty}', 'न्यूनतम {qty}', 'ઓછામાં ઓછું {qty}'],
  'home.recentPayments': ['Recent payments', 'हाल के भुगतान', 'તાજેતરની ચુકવણી'],
  'home.allPayments': ['All payments', 'सभी भुगतान', 'બધી ચુકવણી'],
  'home.received': ['Received', 'मिला', 'મળ્યું'],
  'home.productsCount': ['{count} products', '{count} सामान', '{count} માલ'],
  'home.customersCount': ['{count} customers', '{count} ग्राहक', '{count} ગ્રાહકો'],
  'home.suppliersCount': ['{count} suppliers', '{count} सप्लायर', '{count} સપ્લાયરો'],

  // billing list
  'billing.newSale': ['New sale', 'नई बिक्री', 'નવું વેચાણ'],
  'billing.purchase': ['Purchase', 'ख़रीद', 'ખરીદી'],
  'billing.paymentIn': ['Payment in', 'भुगतान मिला', 'ચુકવણી મળી'],
  'billing.paymentOut': ['Payment out', 'भुगतान दिया', 'ચુકવણી આપી'],
  'billing.expense': ['Expense', 'ख़र्च', 'ખર્ચ'],
  'billing.estimate': ['Estimate / quotation', 'अनुमान / कोटेशन', 'અંદાજ / ભાવપત્રક'],
  'billing.challan': ['Delivery challan', 'डिलीवरी चालान', 'ડિલિવરી ચલણ'],
  'billing.purchaseOrder': ['Purchase order', 'ख़रीद आदेश', 'ખરીદ ઓર્ડર'],
  'billing.filter.sales': ['Sales', 'बिक्री', 'વેચાણ'],
  'billing.filter.quotes': ['Estimates & quotes', 'अनुमान व कोटेशन', 'અંદાજ અને ભાવપત્રક'],
  'billing.filter.challans': ['Challans', 'चालान', 'ચલણ'],
  'billing.filter.returns': ['Returns', 'वापसी', 'પરત'],
  'billing.filter.purchases': ['Purchases', 'ख़रीद', 'ખરીદી'],
  'billing.filter.orders': ['Purchase orders', 'ख़रीद आदेश', 'ખરીદ ઓર્ડર'],
  'billing.search': ['Search number or party', 'नंबर या पार्टी खोजें', 'નંબર કે પાર્ટી શોધો'],
  'billing.empty': ['Nothing here yet', 'अभी यहाँ कुछ नहीं', 'હજી અહીં કંઈ નથી'],
  'billing.emptyHint': ['Bills you create appear here.', 'आपके बनाए बिल यहाँ दिखेंगे।', 'તમે બનાવેલાં બિલ અહીં દેખાશે.'],

  // bill editor
  'bill.new': ['New {type}', 'नया {type}', 'નવું {type}'],
  'bill.edit': ['Edit {type}', '{type} बदलें', '{type} સુધારો'],
  'bill.save': ['Save', 'सेव करें', 'સેવ કરો'],
  'bill.saveRevision': ['Save revision', 'नया संशोधन सेव करें', 'સુધારો સેવ કરો'],
  'bill.revisionNote': [
    'Saving creates a new revision. The previous version, its stock and accounting entries are reversed and kept in the history.',
    'सेव करने पर नया संशोधन बनेगा। पिछला संस्करण, उसकी स्टॉक और हिसाब की एंट्री उलट दी जाएँगी और इतिहास में रहेंगी।',
    'સેવ કરવાથી નવો સુધારો બનશે. અગાઉની આવૃત્તિ, તેની સ્ટોક અને હિસાબની એન્ટ્રી ઉલટાવાશે અને ઇતિહાસમાં રહેશે.',
  ],
  'bill.dueDate': ['Due date', 'देय तारीख़', 'ચૂકવવાની તારીખ'],
  'bill.chooseCustomer': ['Choose customer…', 'ग्राहक चुनें…', 'ગ્રાહક પસંદ કરો…'],
  'bill.chooseSupplier': ['Choose supplier…', 'सप्लायर चुनें…', 'સપ્લાયર પસંદ કરો…'],
  'bill.walkIn': ['Or bill a walk-in customer:', 'या बिना खाते वाले ग्राहक का बिल बनाएँ:', 'અથવા ખાતા વગરના ગ્રાહકનું બિલ બનાવો:'],
  'bill.walkInPlaceholder': ['Walk-in customer', 'नक़द ग्राहक', 'રોકડ ગ્રાહક'],
  'bill.supplierBillNo': ["Supplier's bill number", 'सप्लायर का बिल नंबर', 'સપ્લાયરનો બિલ નંબર'],
  'bill.addItem': ['Add item', 'सामान जोड़ें', 'વસ્તુ ઉમેરો'],
  'bill.custom': ['Custom', 'अन्य', 'અન્ય'],
  'bill.itemName': ['Item name', 'सामान का नाम', 'વસ્તુનું નામ'],
  'bill.inStock': ['In stock {qty}', 'स्टॉक में {qty}', 'સ્ટોકમાં {qty}'],
  'bill.qty': ['Qty ({unit})', 'मात्रा ({unit})', 'જથ્થો ({unit})'],
  'bill.rateIncl': ['Rate ₹ (incl. GST)', 'दर ₹ (GST सहित)', 'ભાવ ₹ (GST સાથે)'],
  'bill.rateExcl': ['Rate ₹ (excl. GST)', 'दर ₹ (GST के बिना)', 'ભાવ ₹ (GST વગર)'],
  'bill.discountPct': ['Discount %', 'छूट %', 'વળતર %'],
  'bill.gstRate': ['GST rate', 'GST दर', 'GST દર'],
  'bill.batch': ['Batch', 'बैच', 'બેચ'],
  'bill.expiry': ['Expiry', 'एक्सपायरी', 'એક્સપાયરી'],
  'bill.onlyInStock': ['Only {qty} in stock', 'स्टॉक में सिर्फ़ {qty}', 'સ્ટોકમાં ફક્ત {qty}'],
  'bill.lineTaxable': ['Taxable {amount}', 'कर योग्य {amount}', 'કરપાત્ર {amount}'],
  'bill.ratesIncludeGst': ['Rates include GST', 'दरों में GST शामिल है', 'ભાવમાં GST સામેલ છે'],
  'bill.ratesIncludeGstHint': ['Applies to lines without their own setting', 'उन लाइनों पर लागू जिनकी अपनी सेटिंग नहीं है', 'જે લાઇનની પોતાની સેટિંગ નથી તેને લાગુ'],
  'bill.otherCharges': ['Other charges', 'अन्य शुल्क', 'અન્ય ચાર્જ'],
  'bill.addCharge': ['Add charge', 'शुल्क जोड़ें', 'ચાર્જ ઉમેરો'],
  'bill.charge': ['Charge', 'शुल्क', 'ચાર્જ'],
  'bill.amount': ['Amount ₹', 'रकम ₹', 'રકમ ₹'],
  'bill.delivery': ['Delivery', 'डिलीवरी', 'ડિલિવરી'],
  'bill.noGst': ['{title} — no GST charged', '{title} — कोई GST नहीं लिया', '{title} — કોઈ GST લીધો નથી'],
  'bill.interstate': ['Inter-state supply (IGST)', 'अंतर-राज्य आपूर्ति (IGST)', 'આંતર-રાજ્ય પુરવઠો (IGST)'],
  'bill.intrastate': ['Intra-state supply (CGST + SGST)', 'राज्य के भीतर आपूर्ति (CGST + SGST)', 'રાજ્યની અંદર પુરવઠો (CGST + SGST)'],
  'bill.placeOfSupply': ['place of supply {code}', 'आपूर्ति स्थान {code}', 'પુરવઠાનું સ્થળ {code}'],
  'bill.addPayment': ['Add payment', 'भुगतान जोड़ें', 'ચુકવણી ઉમેરો'],
  'bill.paymentReceivedNow': ['Payment received now', 'अभी मिला भुगतान', 'હમણાં મળેલી ચુકવણી'],
  'bill.paymentMadeNow': ['Payment made now', 'अभी दिया भुगतान', 'હમણાં આપેલી ચુકવણી'],
  'bill.noPaymentYet': [
    'No payment yet — the bill stays unpaid (credit). You can record payments later.',
    'अभी कोई भुगतान नहीं — बिल उधार रहेगा। भुगतान बाद में दर्ज कर सकते हैं।',
    'હજી કોઈ ચુકવણી નથી — બિલ ઉધાર રહેશે. ચુકવણી પછી નોંધી શકો છો.',
  ],
  'bill.upiRef': ['UPI ref (UTR)', 'UPI संदर्भ (UTR)', 'UPI સંદર્ભ (UTR)'],
  'bill.chequeNo': ['Cheque no.', 'चेक नंबर', 'ચેક નંબર'],
  'bill.reference': ['Reference', 'संदर्भ', 'સંદર્ભ'],
  'bill.upiWarning': [
    'Check the money has arrived in your UPI/bank app before saving — the app does not verify UPI payments.',
    'सेव करने से पहले अपने UPI/बैंक ऐप में देख लें कि पैसा आ गया है — यह ऐप UPI भुगतान की जाँच नहीं करता।',
    'સેવ કરતા પહેલાં તમારી UPI/બેંક એપમાં જુઓ કે પૈસા આવી ગયા છે — આ એપ UPI ચુકવણી ચકાસતી નથી.',
  ],
  'bill.removePayment': ['Remove payment', 'भुगतान हटाएँ', 'ચુકવણી કાઢો'],
  'bill.fullyPaid': ['Fully paid', 'पूरा चुकता', 'પૂરેપૂરું ચૂકતે'],
  'bill.balanceOnCredit': ['Balance on credit', 'उधार बाकी', 'ઉધાર બાકી'],
  'bill.notesLabel': ['Notes printed on the document', 'बिल पर छपने वाले नोट', 'બિલ પર છપાતી નોંધ'],
  'bill.err.incomplete': ['Some items are incomplete — check the highlighted lines', 'कुछ सामान अधूरे हैं — लाल लाइनें देखें', 'કેટલીક વસ્તુઓ અધૂરી છે — લાલ લાઇનો જુઓ'],
  'bill.err.noItems': ['Add at least one item', 'कम से कम एक सामान जोड़ें', 'ઓછામાં ઓછી એક વસ્તુ ઉમેરો'],
  'bill.err.date': ['Enter the date as YYYY-MM-DD', 'तारीख़ YYYY-MM-DD में लिखें', 'તારીખ YYYY-MM-DD રીતે લખો'],
  'bill.err.chooseCustomer': ['Choose a customer', 'ग्राहक चुनें', 'ગ્રાહક પસંદ કરો'],
  'bill.err.chooseSupplier': ['Choose a supplier', 'सप्लायर चुनें', 'સપ્લાયર પસંદ કરો'],
  'bill.err.itemName': ['Enter an item name', 'सामान का नाम लिखें', 'વસ્તુનું નામ લખો'],
  'bill.err.qty': ['Enter a quantity', 'मात्रा लिखें', 'જથ્થો લખો'],
  'bill.err.price': ['Enter a valid price', 'सही दर लिखें', 'સાચો ભાવ લખો'],
  'bill.err.discount': ['Discount must be a percentage', 'छूट प्रतिशत में होनी चाहिए', 'વળતર ટકામાં હોવું જોઈએ'],
  'bill.creditLimit': ['Credit limit', 'उधार सीमा', 'ઉધાર મર્યાદા'],
  'bill.saveAnyway': ['Save anyway', 'फिर भी सेव करें', 'તો પણ સેવ કરો'],

  // document
  'doc.revision': ['revision {n}', 'संशोधन {n}', 'સુધારો {n}'],
  'doc.cancelledOn': ['Cancelled {date} — {reason}', '{date} को रद्द — {reason}', '{date} એ રદ — {reason}'],
  'doc.sharePdf': ['Share PDF', 'PDF भेजें', 'PDF મોકલો'],
  'doc.print': ['Print', 'प्रिंट', 'પ્રિન્ટ'],
  'doc.printOn': ['Print receipt on {name}', '{name} पर रसीद प्रिंट करें', '{name} પર રસીદ પ્રિન્ટ કરો'],
  'doc.whatsapp': ['Message on WhatsApp', 'WhatsApp पर भेजें', 'WhatsApp પર મોકલો'],
  'doc.recordReceived': ['Record payment received', 'मिला भुगतान दर्ज करें', 'મળેલી ચુકવણી નોંધો'],
  'doc.recordMade': ['Record payment made', 'दिया भुगतान दर्ज करें', 'આપેલી ચુકવણી નોંધો'],
  'doc.toInvoice': ['Convert to invoice', 'बिल में बदलें', 'બિલમાં ફેરવો'],
  'doc.toCreditNote': ['Sales return / credit note', 'बिक्री वापसी / क्रेडिट नोट', 'વેચાણ પરત / ક્રેડિટ નોટ'],
  'doc.toChallan': ['Make delivery challan', 'डिलीवरी चालान बनाएँ', 'ડિલિવરી ચલણ બનાવો'],
  'doc.toDebitNote': ['Purchase return / debit note', 'ख़रीद वापसी / डेबिट नोट', 'ખરીદ પરત / ડેબિટ નોટ'],
  'doc.toPurchaseBill': ['Goods received: make purchase bill', 'माल मिला: ख़रीद बिल बनाएँ', 'માલ મળ્યો: ખરીદ બિલ બનાવો'],
  'doc.madeFrom': ['Made from this document', 'इससे बने दस्तावेज़', 'આમાંથી બનેલા દસ્તાવેજ'],
  'doc.charge': ['Charge', 'शुल्क', 'ચાર્જ'],
  'doc.placeOfSupply': ['Place of supply: {name} ({code})', 'आपूर्ति स्थान: {name} ({code})', 'પુરવઠાનું સ્થળ: {name} ({code})'],
  'doc.payment': ['Payment', 'भुगतान', 'ચુકવણી'],
  'doc.void': ['void', 'रद्द', 'રદ'],
  'doc.released': ['released', 'छोड़ा गया', 'છૂટું કર્યું'],
  'doc.voidPayment': ['Void payment', 'भुगतान रद्द करें', 'ચુકવણી રદ કરો'],
  'doc.close': ['Close', 'बंद करें', 'બંધ કરો'],
  'doc.edit': ['Edit (new revision)', 'बदलें (नया संशोधन)', 'સુધારો (નવી આવૃત્તિ)'],
  'doc.cancelDoc': ['Cancel document…', 'दस्तावेज़ रद्द करें…', 'દસ્તાવેજ રદ કરો…'],
  'doc.neverDeleted': [
    'Documents are never deleted. Cancelling reverses stock and accounts and keeps the record.',
    'दस्तावेज़ कभी मिटाए नहीं जाते। रद्द करने पर स्टॉक और हिसाब उलट जाते हैं और रिकॉर्ड बना रहता है।',
    'દસ્તાવેજ ક્યારેય કાઢી નખાતા નથી. રદ કરવાથી સ્ટોક અને હિસાબ ઉલટાય છે અને રેકોર્ડ રહે છે.',
  ],
  'doc.created': ['Created {date}', '{date} को बना', '{date} એ બન્યું'],
  'doc.cancelTitle': ['Cancel {number}?', '{number} रद्द करें?', '{number} રદ કરવું છે?'],
  'doc.cancelMessage': [
    'Stock and accounting entries are reversed. Payments linked to it become unallocated credit for the party. The document stays in your records marked cancelled.',
    'स्टॉक और हिसाब की एंट्री उलट दी जाएँगी। इससे जुड़े भुगतान पार्टी के खाते में जमा रहेंगे। दस्तावेज़ "रद्द" लिखकर रिकॉर्ड में रहेगा।',
    'સ્ટોક અને હિસાબની એન્ટ્રી ઉલટાશે. તેની સાથે જોડાયેલી ચુકવણી પાર્ટીના ખાતામાં જમા રહેશે. દસ્તાવેજ "રદ" તરીકે રેકોર્ડમાં રહેશે.',
  ],
  'doc.cancelConfirm': ['Cancel document', 'दस्तावेज़ रद्द करें', 'દસ્તાવેજ રદ કરો'],

  // products list
  'products.add': ['Add product', 'सामान जोड़ें', 'માલ ઉમેરો'],
  'products.search': ['Search name, SKU, barcode, HSN', 'नाम, SKU, बारकोड, HSN खोजें', 'નામ, SKU, બારકોડ, HSN શોધો'],
  'products.all': ['All', 'सभी', 'બધા'],
  'products.low': ['Low stock', 'कम स्टॉक', 'ઓછો સ્ટોક'],
  'products.goods': ['Goods', 'माल', 'માલ'],
  'products.services': ['Services', 'सेवाएँ', 'સેવાઓ'],
  'products.archived': ['Archived', 'संग्रहित', 'આર્કાઇવ'],
  'products.lowSuffix': ['low', 'कम', 'ઓછું'],
  'products.service': ['Service', 'सेवा', 'સેવા'],
  'products.noTracking': ['No stock tracking', 'स्टॉक नहीं गिना जाता', 'સ્ટોક ગણાતો નથી'],
  'products.noMatches': ['No matches', 'कुछ नहीं मिला', 'કંઈ મળ્યું નહીં'],
  'products.none': ['No products yet', 'अभी कोई सामान नहीं', 'હજી કોઈ માલ નથી'],
  'products.noneHint': ['Add products one by one or import a CSV file.', 'सामान एक-एक करके जोड़ें या CSV फ़ाइल इम्पोर्ट करें।', 'માલ એક પછી એક ઉમેરો અથવા CSV ફાઇલ ઇમ્પોર્ટ કરો.'],
  'products.notFound': ['Not found', 'नहीं मिला', 'મળ્યું નહીં'],
  'products.notFoundCode': ['No product has the code {code}.', 'कोड {code} वाला कोई सामान नहीं है।', 'કોડ {code} વાળો કોઈ માલ નથી.'],

  // lock
  'lock.enterPin': ['Enter PIN', 'PIN डालें', 'PIN નાખો'],
  'lock.locked': ['Your billing data is locked', 'आपका बिलिंग डेटा लॉक है', 'તમારો બિલિંગ ડેટા લૉક છે'],
  'lock.tooMany': ['Too many attempts. Try again in {seconds} seconds.', 'बहुत बार कोशिश हुई। {seconds} सेकंड बाद फिर कोशिश करें।', 'ઘણા પ્રયત્નો થયા. {seconds} સેકન્ડ પછી ફરી પ્રયત્ન કરો.'],
  'lock.wrong': ['Wrong PIN ({count} failed attempts)', 'ग़लत PIN ({count} असफल कोशिशें)', 'ખોટો PIN ({count} નિષ્ફળ પ્રયત્નો)'],
  'lock.fingerprint': ['Use fingerprint', 'फ़िंगरप्रिंट से खोलें', 'ફિંગરપ્રિન્ટથી ખોલો'],

  // settings
  'settings.switchBusiness': ['Switch business', 'व्यवसाय बदलें', 'વ્યવસાય બદલો'],
  'settings.onThisPhone': ['{count} on this phone', 'इस फ़ोन पर {count}', 'આ ફોન પર {count}'],
  'settings.addBusiness': ['Add another business', 'दूसरा व्यवसाय जोड़ें', 'બીજો વ્યવસાય ઉમેરો'],
  'settings.businessProfile': ['Business profile', 'व्यवसाय प्रोफ़ाइल', 'વ્યવસાય પ્રોફાઇલ'],
  'settings.edit': ['Edit', 'बदलें', 'સુધારો'],
  'settings.billing': ['Billing', 'बिलिंग', 'બિલિંગ'],
  'settings.invoiceDesign': ['Invoice design & printing', 'बिल का डिज़ाइन और प्रिंटिंग', 'બિલની ડિઝાઇન અને પ્રિન્ટિંગ'],
  'settings.invoiceDesignHint': ['Template, paper size, language, colours, signature', 'टेम्पलेट, काग़ज़ का आकार, भाषा, रंग, हस्ताक्षर', 'ટેમ્પલેટ, કાગળનું માપ, ભાષા, રંગ, સહી'],
  'settings.printer': ['Bluetooth printer', 'ब्लूटूथ प्रिंटर', 'બ્લૂટૂથ પ્રિન્ટર'],
  'settings.printerHint': ['58/80 mm thermal receipt printer', '58/80 mm थर्मल रसीद प्रिंटर', '58/80 mm થર્મલ રસીદ પ્રિન્ટર'],
  'settings.import': ['Import products or parties (CSV)', 'सामान या पार्टियाँ इम्पोर्ट करें (CSV)', 'માલ કે પાર્ટીઓ ઇમ્પોર્ટ કરો (CSV)'],
  'settings.dataSecurity': ['Data & security', 'डेटा और सुरक्षा', 'ડેટા અને સુરક્ષા'],
  'settings.backup': ['Backup & restore', 'बैकअप और रिस्टोर', 'બેકઅપ અને રિસ્ટોર'],
  'settings.backupHint': ['Encrypted backups with your passphrase', 'आपके पासफ़्रेज़ से एन्क्रिप्टेड बैकअप', 'તમારા પાસફ્રેઝથી એન્ક્રિપ્ટેડ બેકઅપ'],
  'settings.appLock': ['App lock', 'ऐप लॉक', 'એપ લૉક'],
  'settings.pinOn': ['PIN is on', 'PIN चालू है', 'PIN ચાલુ છે'],
  'settings.pinOff': ['PIN is off', 'PIN बंद है', 'PIN બંધ છે'],
  'settings.checking': ['Checking…', 'जाँच हो रही है…', 'તપાસ ચાલુ છે…'],
  'settings.integrity': ['Check data integrity', 'डेटा की जाँच करें', 'ડેટા તપાસો'],
  'settings.integrityHint': ['Verifies the database, books and stock ledger', 'डेटाबेस, हिसाब-किताब और स्टॉक खाता जाँचता है', 'ડેટાબેઝ, હિસાબ અને સ્ટોક ખાતું તપાસે છે'],
  'settings.lockNow': ['Lock now', 'अभी लॉक करें', 'હમણાં લૉક કરો'],
  'settings.appearance': ['Appearance', 'दिखावट', 'દેખાવ'],
  'settings.system': ['System', 'फ़ोन जैसा', 'ફોન મુજબ'],
  'settings.light': ['Light', 'हल्का', 'આછું'],
  'settings.dark': ['Dark', 'गहरा', 'ઘેરું'],
  'settings.language': ['App language', 'ऐप की भाषा', 'એપની ભાષા'],
  'settings.languageHint': [
    'Main screens are translated; setup screens are still in English. Printed bills have their own language setting.',
    'मुख्य स्क्रीन अनुवादित हैं; सेटअप स्क्रीन अभी अंग्रेज़ी में हैं। छपे बिल की भाषा अलग से चुनी जाती है।',
    'મુખ્ય સ્ક્રીન અનુવાદિત છે; સેટઅપ સ્ક્રીન હજી અંગ્રેજીમાં છે. છપાયેલા બિલની ભાષા અલગથી પસંદ થાય છે.',
  ],
  'settings.offline': ['Offline & private', 'ऑफ़लाइन और निजी', 'ઑફલાઇન અને ખાનગી'],
  'settings.offlineText': [
    'All data is stored only on this phone in an encrypted database. The app makes no network requests. Keep regular backups off the phone.',
    'सारा डेटा सिर्फ़ इसी फ़ोन पर एन्क्रिप्टेड डेटाबेस में रहता है। ऐप इंटरनेट का इस्तेमाल नहीं करता। नियमित बैकअप फ़ोन के बाहर रखें।',
    'બધો ડેટા ફક્ત આ ફોન પર એન્ક્રિપ્ટેડ ડેટાબેઝમાં રહે છે. એપ ઇન્ટરનેટ વાપરતી નથી. નિયમિત બેકઅપ ફોનની બહાર રાખો.',
  ],
  'settings.worksOffline': ['Works fully offline', 'पूरी तरह ऑफ़लाइन चलता है', 'પૂરેપૂરું ઑફલાઇન ચાલે છે'],
  'settings.current': ['Current', 'अभी वाला', 'હાલનો'],
  'settings.allPassed': ['All checks passed', 'सभी जाँच सही', 'બધી તપાસ બરાબર'],
  'settings.allPassedText': [
    'Database file, links, double-entry balance, stock ledger and bill payments are consistent.',
    'डेटाबेस फ़ाइल, लिंक, दोहरी प्रविष्टि का संतुलन, स्टॉक खाता और बिल भुगतान सही हैं।',
    'ડેટાબેઝ ફાઇલ, લિંક, બેવડી નોંધનું સંતુલન, સ્ટોક ખાતું અને બિલની ચુકવણી બરાબર છે.',
  ],
  'settings.problems': ['Problems found', 'समस्याएँ मिलीं', 'સમસ્યાઓ મળી'],
  'settings.checkFailed': ['Check failed', 'जाँच नहीं हो सकी', 'તપાસ થઈ શકી નહીં'],
} as const satisfies Record<string, Entry>;

export type UiKey = keyof typeof S;
export type Vars = Record<string, string | number>;

const INDEX: Record<UiLang, 0 | 1 | 2> = { en: 0, hi: 1, gu: 2 };

export function translate(lang: UiLang, key: UiKey, vars?: Vars): string {
  const s: string = S[key][INDEX[lang]];
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}

/** Every entry, for tests that check completeness and placeholders. */
export function allEntries(): [UiKey, Entry][] {
  return Object.entries(S) as [UiKey, Entry][];
}

const DOC_NAMES: Record<DocType, Entry> = {
  sales_invoice: ['Sales invoice', 'बिक्री बिल', 'વેચાણ બિલ'],
  credit_note: ['Credit note / sales return', 'क्रेडिट नोट / बिक्री वापसी', 'ક્રેડિટ નોટ / વેચાણ પરત'],
  estimate: ['Estimate', 'अनुमान', 'અંદાજ'],
  quotation: ['Quotation', 'कोटेशन', 'ભાવપત્રક'],
  proforma: ['Proforma invoice', 'प्रोफ़ॉर्मा बिल', 'પ્રોફોર્મા બિલ'],
  delivery_challan: ['Delivery challan', 'डिलीवरी चालान', 'ડિલિવરી ચલણ'],
  purchase_invoice: ['Purchase bill', 'ख़रीद बिल', 'ખરીદ બિલ'],
  debit_note: ['Debit note / purchase return', 'डेबिट नोट / ख़रीद वापसी', 'ડેબિટ નોટ / ખરીદ પરત'],
  purchase_order: ['Purchase order', 'ख़रीद आदेश', 'ખરીદ ઓર્ડર'],
};

export function docTypeName(type: DocType, lang: UiLang): string {
  return DOC_NAMES[type]?.[INDEX[lang]] ?? type;
}

export function allDocTypeNames(): [DocType, Entry][] {
  return Object.entries(DOC_NAMES) as [DocType, Entry][];
}
