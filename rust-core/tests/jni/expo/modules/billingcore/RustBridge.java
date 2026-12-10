package expo.modules.billingcore;

/** Same class name and native signature as the Kotlin object in the Android module. */
public final class RustBridge {
    public static native String nativeCall(String method, String payload);
}
