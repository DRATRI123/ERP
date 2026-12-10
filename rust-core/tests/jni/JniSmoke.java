import expo.modules.billingcore.RustBridge;

/**
 * Proves the JNI boundary on a desktop JVM: loads libbilling_core, opens an encrypted
 * database, creates a business, a product and an invoice through the same entry point the
 * Android app uses, and checks the results.
 */
public class JniSmoke {
    static String call(String method, String payload) {
        String out = RustBridge.nativeCall(method, payload);
        System.out.println(method + " -> " + (out.length() > 160 ? out.substring(0, 160) + "…" : out));
        return out;
    }

    static String field(String json, String name) {
        int i = json.indexOf("\"" + name + "\":");
        if (i < 0) throw new AssertionError(name + " missing in " + json);
        int s = i + name.length() + 3;
        if (json.charAt(s) == '"') return json.substring(s + 1, json.indexOf('"', s + 1));
        int e = s;
        while (e < json.length() && "-0123456789".indexOf(json.charAt(e)) >= 0) e++;
        return json.substring(s, e);
    }

    static void check(boolean ok, String msg) {
        if (!ok) throw new AssertionError(msg);
    }

    public static void main(String[] args) {
        System.loadLibrary("billing_core");
        String db = args[0];
        String key = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
        check(call("engine.open", "{\"path\":\"" + db + "\",\"key\":\"" + key + "\"}").contains("\"ok\":true"), "open");
        String biz = field(call("business.create", "{\"business\":{\"name\":\"JNI Shop\",\"state_code\":\"24\"}}"), "id");
        String pid = field(call("product.create", "{\"business_id\":\"" + biz + "\",\"product\":{\"name\":\"Soap\",\"selling_price\":2500,\"opening_stock\":10000}}"), "id");
        String inv = call("document.create", "{\"business_id\":\"" + biz + "\",\"document\":{\"doc_type\":\"sales_invoice\",\"doc_date\":\"2026-12-10\",\"lines\":[{\"product_id\":\"" + pid + "\",\"qty\":4000}],\"payments\":[{\"mode\":\"upi\",\"amount\":10000}]}}");
        check(field(inv, "grand_total").equals("10000"), "grand total");
        check(field(inv, "payment_status").equals("paid"), "paid");
        String bad = call("document.create", "{oops");
        check(bad.contains("\"bad_request\""), "bad request envelope");
        String unicode = call("util.format_inr", "{\"amount\":12345678}");
        check(unicode.contains("₹1,23,456.78"), "UTF-8 round trip");
        call("engine.close", "{}");
        System.out.println("JNI smoke test passed");
    }
}
