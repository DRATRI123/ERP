/**
 * Barcode scanning with the camera. Bluetooth / USB scanners that work as a keyboard (most do)
 * can type into the field below instead — they send the code followed by Enter.
 */
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { View } from 'react-native';

import { Button, Field, Screen, T } from '../components/ui';
import { deliverScan } from '../state/scan';
import { radius, space } from '../theme';

export function ScanScreen() {
  const [permission, requestPermission] = useCameraPermissions();
  const [typed, setTyped] = useState('');
  const done = useRef(false);

  const finish = (code: string) => {
    const c = code.trim();
    if (!c || done.current) return;
    done.current = true;
    router.back();
    // Deliver after navigating back so the receiving screen is focused.
    setTimeout(() => deliverScan(c), 50);
  };

  const onScan = (r: BarcodeScanningResult) => finish(r.data);

  return (
    <Screen scroll={false}>
      {permission?.granted ? (
        <View style={{ height: 320, borderRadius: radius.lg, overflow: 'hidden', marginBottom: space.lg }}>
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'code93', 'itf14', 'qr'] }}
            onBarcodeScanned={onScan}
          />
        </View>
      ) : (
        <View style={{ gap: space.md, marginBottom: space.lg }}>
          <T>Camera permission is needed to scan barcodes.</T>
          <Button title="Allow camera" onPress={() => void requestPermission()} />
        </View>
      )}
      <Field
        label="Or type / use a Bluetooth scanner"
        value={typed}
        onChangeText={setTyped}
        autoFocus={!permission?.granted}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={() => finish(typed)}
      />
      <Button title="Use this code" onPress={() => finish(typed)} disabled={!typed.trim()} />
    </Screen>
  );
}
