package com.clj.blesample.operation;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.Service;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattService;
import android.content.Intent;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;

import com.clj.blesample.R;
import com.clj.fastble.BleManager;
import com.clj.fastble.callback.BleNotifyCallback;
import com.clj.fastble.callback.BleGattCallback;
import com.clj.fastble.callback.BleScanCallback;
import com.clj.fastble.data.BleDevice;
import com.clj.fastble.exception.BleException;
import com.clj.fastble.scan.BleScanRuleConfig;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;

import android.media.AudioAttributes;
import android.media.SoundPool;

import java.util.ArrayList;
import java.util.regex.Matcher;
import java.util.regex.Pattern;


/** @noinspection FieldMayBeFinal, CallToPrintStackTrace , unused */
public class BleForegroundService extends Service {

    // --- BiquadFilter ---
    private static class BiquadFilter {
        private final double b0, b1, b2, a1, a2;
        private double x1, x2, y1, y2; // filter state

        BiquadFilter(double b0, double b1, double b2, double a1, double a2) {
            this.b0 = b0; this.b1 = b1; this.b2 = b2;
            this.a1 = a1; this.a2 = a2;
            reset();
        }

        /** Process one sample and return the filtered output. */
        double process(double x0) {
            double y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
            x2 = x1; x1 = x0;
            y2 = y1; y1 = y0;
            return y0;
        }

        /** Clear internal state (call between non-contiguous data blocks). */
        void reset() {
            x1 = x2 = y1 = y2 = 0.0;
        }
    }

    // --- Pre-computed filter coefficients ---
    // 3 Hz low-pass  (PPG noise removal) - Fs = 31 Hz
    private BiquadFilter lpFilterRed = new BiquadFilter(0.06381, 0.12762, 0.06381, -1.16937, 0.42462);
    private BiquadFilter lpFilterIR  = new BiquadFilter(0.06381, 0.12762, 0.06381, -1.16937, 0.42462);

    // 0.5–2.5 Hz band-pass (PPG heart-rate isolation) - Fs = 31 Hz
    //   Stage 1: 0.5 Hz high-pass
    private BiquadFilter bpHighRed = new BiquadFilter(0.93084, -1.86169, 0.93084, -1.85690, 0.86648);
    private BiquadFilter bpHighIR  = new BiquadFilter(0.93084, -1.86169, 0.93084, -1.85690, 0.86648);
    //   Stage 2: 2.5 Hz low-pass
    private BiquadFilter bpLowRed  = new BiquadFilter(0.04680, 0.09360, 0.04680, -1.30176, 0.48895);
    private BiquadFilter bpLowIR   = new BiquadFilter(0.04680, 0.09360, 0.04680, -1.30176, 0.48895);

    // 0.2 Hz high-pass  (accelerometer DC / gravity removal) - Fs = 34.4 Hz
    private BiquadFilter hpFilterX = new BiquadFilter(0.97450, -1.94901, 0.97450, -1.94835, 0.94966);
    private BiquadFilter hpFilterY = new BiquadFilter(0.97450, -1.94901, 0.97450, -1.94835, 0.94966);
    private BiquadFilter hpFilterZ = new BiquadFilter(0.97450, -1.94901, 0.97450, -1.94835, 0.94966);

    private static final String TAG = "MyBleForegroundService";
//    private JSONObject collectedData = new JSONObject();
    private StringBuffer collectedData = new StringBuffer();
    private Handler handler = new Handler();
    private final int PERIODIC_INTERVAL = 4 * 1000; // 4 seconds
    private final int SCAN_INTERVAL = 5 * 10; // 5 seconds for scanning
    private BleDevice bleDevice;
    private String phoneNumber;
    private boolean isScanning = false;
    private boolean somethingWrong = false;
    private int counter = 1;
    private SoundPool soundPool;
    private int soundId;
    private PowerManager.WakeLock wakeLock;

    @Override
    public void onCreate() {
        super.onCreate();
        startForegroundService();
        startWakeLock();

        // Initialize SoundPool
        AudioAttributes audioAttributes = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

        soundPool = new SoundPool.Builder()
                .setMaxStreams(1)
                .setAudioAttributes(audioAttributes)
                .build();

        // Load the sound
        soundId = soundPool.load(this, R.raw.connect_sound, 1); // Adjust the sound file name if needed

        handler.postDelayed(dataSender, PERIODIC_INTERVAL); // Start periodic data sending
        handler.postDelayed(scanRunnable, SCAN_INTERVAL); // Start periodic scanning
        handler.postDelayed(soundRunnable, 1000); // Start periodic scanning
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null) {
            // Retrieve the BleDevice if it exists
            if (intent.hasExtra("device")) {
                bleDevice = intent.getParcelableExtra("device"); // Retrieve the BleDevice
                if (bleDevice != null) {
                    startBleNotification(bleDevice); // Start BLE notifications
                }
            }

            // Retrieve the phone number if it exists
            if (intent.hasExtra("phone")) {
                phoneNumber = intent.getStringExtra("phone");
                if (phoneNumber != null && !phoneNumber.isEmpty()) {
                    // Handle the phone number as needed
//                    handler.post(()->Toast.makeText(BleForegroundService.this, "Phone number received: " + phoneNumber, Toast.LENGTH_LONG).show());
                    Log.d("BleForegroundService", "Received phone number: " + phoneNumber);
                }
            }
            // Retrieve the userInformation map
//          If Foreground activity isn't working remove this
            if (intent.hasExtra("user_info")) {
                HashMap<String, Object> userInfo = (HashMap<String, Object>) intent.getSerializableExtra("user_info");
                if (userInfo != null) {
                    for (Map.Entry<String, Object> entry : userInfo.entrySet()) {
                        String key = entry.getKey();
                        Object value = entry.getValue();
//                        Log.d("BleForegroundService", "User Info - " + key + ": " + value);
//                        handler.post(()->Toast.makeText(BleForegroundService.this, "User Info - " + key + ": " + value, Toast.LENGTH_LONG).show());



                        // Display Toast for each entry
//                        handler.post(() -> Toast.makeText(this, key + ": " + value, Toast.LENGTH_SHORT).show());
                    }
                }
            }
//            Till here
        }
        return START_STICKY;
    }

    // Foreground service setup
    private void startForegroundService() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    "ForegroundServiceChannel",
                    "BLE Notification Service",
                    NotificationManager.IMPORTANCE_HIGH
            );
            NotificationManager manager = getSystemService(NotificationManager.class);
            manager.createNotificationChannel(channel);
        }

        Notification notification = new NotificationCompat.Builder(this, "ForegroundServiceChannel")
                .setContentTitle("BLE Service Running")
                .setContentText("Listening for BLE notifications")
                .setSmallIcon(R.drawable.ic_launcher_new)
                .setPriority(NotificationCompat.PRIORITY_HIGH) // Set the priority to high
                .setOngoing(true) // Makes it a persistent notification
                .build();

        startForeground(1, notification);
    }

    private void startWakeLock() {
        try {
            PowerManager powerManager = (PowerManager) getSystemService(POWER_SERVICE);
            wakeLock = powerManager.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "MyApp::BleWakeLock");
            wakeLock.acquire();
//            handler.post(() -> Toast.makeText(BleForegroundService.this, "WakeLock Acquired", Toast.LENGTH_LONG).show());
        } catch (SecurityException e) {
            // Handle the case where permission is not granted
            Log.e("WakeLockError", "Permission denied for acquiring WakeLock", e);
//            handler.post(() -> Toast.makeText(BleForegroundService.this, "Failed to acquire WakeLock: Permission denied", Toast.LENGTH_LONG).show());
        } catch (Exception e) {
            // Handle any other exceptions
            Log.e("WakeLockError", "An error occurred while acquiring WakeLock", e);
//            handler.post(() -> Toast.makeText(BleForegroundService.this, "Failed to acquire WakeLock", Toast.LENGTH_LONG).show());
        }

    }

    // Method to start BLE notification listening with the first characteristic that has the NOTIFY property
    public void startBleNotification(final BleDevice bleDevice) {
        BluetoothGattCharacteristic notifyCharacteristic = findNotifyCharacteristic(bleDevice);

        if (notifyCharacteristic != null) {
//            final String serviceUuid = notifyCharacteristic.getService().getUuid().toString();
//            final String characteristicUuid = notifyCharacteristic.getUuid().toString();
//            try {
//                collectedData.put("SERVICE_UUID", serviceUuid);
//                collectedData.put("CHARACTERISTIC_UUID", characteristicUuid);
//                //handler.post(() -> Toast.makeText(BleForegroundService.this, "Sending UUIDs to API", Toast.LENGTH_SHORT).show());
//                // sendDataToApi(); // Uncomment this if you want to send UUIDs to API
//            } catch (JSONException e) {
//                e.printStackTrace();
//            }

            BleManager.getInstance().notify(
                    bleDevice,
                    notifyCharacteristic.getService().getUuid().toString(),
                    notifyCharacteristic.getUuid().toString(),
                    new BleNotifyCallback() {
                        @Override
                        public void onNotifySuccess() {
                            Log.d(TAG, "BLE Notification started successfully");
//                            handler.post(() -> Toast.makeText(BleForegroundService.this, "Notify success", Toast.LENGTH_SHORT).show());
                        }

                        @Override
                        public void onNotifyFailure(BleException exception) {
                            Log.e(TAG, "BLE Notification failed: " + exception.toString());
                            //handler.post(() -> Toast.makeText(BleForegroundService.this, "Notify failure", Toast.LENGTH_SHORT).show());
                        }

                        @Override
                        public void onCharacteristicChanged(byte[] data) {
                            String receivedData = new String(data, StandardCharsets.UTF_8).trim();
//                            handler.post(() -> Toast.makeText(BleForegroundService.this, "Data received: " + receivedData, Toast.LENGTH_SHORT).show());

                            if (!receivedData.isEmpty()) {
                                //Parsing receved data
                                boolean isNormal = isDataNormal(receivedData);
//                                boolean isNormal = true;
                                if (isNormal) {
                                    Log.d(TAG, "received data is normal");
//                                    handler.post(() -> Toast.makeText(BleForegroundService.this, "Received data is normal", Toast.LENGTH_SHORT).show());
                                } else {
                                    //In case of abnormal, set a flag
//                                    handler.post(() -> Toast.makeText(BleForegroundService.this, "Received data contains out-of-range values sending to api", Toast.LENGTH_SHORT).show());
                                    somethingWrong = true;
                                }

                                // Append to collected data
                                collectedData.append(receivedData);

                            } else {
                                collectedData.append("[EMPTY_DATA]"); // Append placeholder for empty data
                            }
                        }
                    });
        } else {
            Log.e(TAG, "No characteristic with NOTIFY property found");
            //handler.post(() -> Toast.makeText(BleForegroundService.this, "No notify characteristic found", Toast.LENGTH_LONG).show());
//            try {
//                collectedData.put("oho", "No characteristic with NOTIFY property found");
//            } catch (JSONException e) {
//                e.printStackTrace();
//            }
        }
    }

//    Data filter
private boolean isDataNormal(String data) {
    try {
        // 1. Check Accelerometer: A<index>,x,y,z
        Pattern accelPattern = Pattern.compile("A\\d+,(-?\\d+\\.\\d*|\\d+),(-?\\d+\\.\\d*|\\d+),(-?\\d+\\.\\d*|\\d+)");
        Matcher accelMatcher = accelPattern.matcher(data);
        while (accelMatcher.find()) {
            double x = Double.parseDouble(accelMatcher.group(1));
            double y = Double.parseDouble(accelMatcher.group(2));
            double z = Double.parseDouble(accelMatcher.group(3));
            if (Math.abs(x) > 10 || Math.abs(y) > 10 || Math.abs(z) > 10) {
                return false;
            }
        }

        // 2. Check PPG (Red/IR): O<index>,red,ir
        Pattern redIrPattern = Pattern.compile("O\\d+,(-?\\d+\\.\\d*|\\d+),(-?\\d+\\.\\d*|\\d+)");
        Matcher redIrMatcher = redIrPattern.matcher(data);
        while (redIrMatcher.find()) {
            int red = (int) Double.parseDouble(redIrMatcher.group(1));
            int ir = (int) Double.parseDouble(redIrMatcher.group(2));
            if (red < 9500 || red > 10500) {
                return false;
            }
            if (ir < 8500 || ir > 9500) {
                return false;
            }
        }

        // 3. Check Temperature: T<index>,ambient,body
        Pattern tempPattern = Pattern.compile("T\\d+,(-?\\d+\\.\\d*|\\d+),(-?\\d+\\.\\d*|\\d+)");
        Matcher tempMatcher = tempPattern.matcher(data);
        while (tempMatcher.find()) {
            double temperature = Double.parseDouble(tempMatcher.group(2));
            if (temperature < 97.0 || temperature > 100.0) {
                return false;
            }
        }

        return true;
    } catch (Exception e) {
        return true; 
    }
}

    // Method to find the first characteristic with NOTIFY property
    private BluetoothGattCharacteristic findNotifyCharacteristic(BleDevice bleDevice) {
        BluetoothGatt gatt = BleManager.getInstance().getBluetoothGatt(bleDevice);
        for (BluetoothGattService service : gatt.getServices()) {
            for (BluetoothGattCharacteristic characteristic : service.getCharacteristics()) {
                int properties = characteristic.getProperties();
                if ((properties & BluetoothGattCharacteristic.PROPERTY_NOTIFY) != 0) {
                    //handler.post(() -> Toast.makeText(BleForegroundService.this, "Found characteristic!", Toast.LENGTH_SHORT).show());
                    return characteristic;
                }
            }
        }
        return null;
    }

    // Periodic runnable to scan for the BLE device every 5 seconds if not connected
    private Runnable scanRunnable = new Runnable() {
        @Override
        public void run() {
            if (bleDevice == null || !BleManager.getInstance().isConnected(bleDevice)) {
                startScanForBleDevice();
            }
            handler.postDelayed(this, SCAN_INTERVAL); // Schedule the next scan
        }
    };

    // Periodic runnable to scan for the BLE device every 5 seconds if not connected
    private Runnable soundRunnable = new Runnable() {
        @Override
        public void run() {
//            soundPool.play(soundId, 1, 1, 0, 0, 1); // Play the sound
            handler.postDelayed(this, 1000); // Schedule the next scan
        }
    };

    // Start scanning for the BLE device using its MAC address
    private void startScanForBleDevice() {
        if (isScanning) return; // Prevent multiple scans at the same time
        isScanning = true;
        String macAddress = bleDevice != null ? bleDevice.getMac() : null;
        //handler.post(() -> Toast.makeText(BleForegroundService.this, "Scanning for device: " + macAddress, Toast.LENGTH_SHORT).show());

        BleScanRuleConfig scanRuleConfig = new BleScanRuleConfig.Builder()
                .setScanTimeOut(30000) // Set timeout to 30 seconds (30000 ms)
                .build();

        BleManager.getInstance().initScanRule(scanRuleConfig);

        BleManager.getInstance().scan(new BleScanCallback() {
            @Override
            public void onScanStarted(boolean success) {
                //handler.post(() -> Toast.makeText(BleForegroundService.this, "Scan started", Toast.LENGTH_SHORT).show());
            }

            @Override
            public void onLeScan(BleDevice scannedDevice) {
                if (macAddress != null && scannedDevice.getMac().equals(macAddress)) {
                    // Stop scanning and connect to the device
                    BleManager.getInstance().cancelScan();
                    connect(scannedDevice);
                }
            }

            @Override
            public void onScanning(BleDevice scannedDevice) {
                // Can be used to track scanned devices
            }

            @Override
            public void onScanFinished(List<BleDevice> scanResultList) {
                //handler.post(() -> Toast.makeText(BleForegroundService.this, "Scan finished", Toast.LENGTH_SHORT).show());
                isScanning = false; // Reset scanning state
            }
        });
    }

    // Connect to the specified BLE device
    private void connect(final BleDevice scannedDevice) {
        BleManager.getInstance().connect(scannedDevice, new BleGattCallback() {
            @Override
            public void onStartConnect() {
                Log.d(TAG, "Connecting to BLE device...");
                //handler.post(() -> Toast.makeText(BleForegroundService.this, "Connecting...", Toast.LENGTH_SHORT).show());
            }

            @Override
            public void onConnectFail(BleDevice bleDevice, BleException exception) {
                Log.e(TAG, "BLE Connect failed: " + exception.toString());
                //handler.post(() -> Toast.makeText(BleForegroundService.this, "Connect failed", Toast.LENGTH_SHORT).show());
                isScanning = false; // Reset scanning state
            }

            @Override
            public void onConnectSuccess(BleDevice bleDevice, BluetoothGatt gatt, int status) {
                Log.d(TAG, "Connected to BLE device successfully");
                //handler.post(() -> Toast.makeText(BleForegroundService.this, "Connected to device", Toast.LENGTH_SHORT).show());
//                soundPool.play(soundId, 1, 1, 0, 0, 1); // Play the sound
                startBleNotification(bleDevice); // Start notifications after successful connection
                isScanning = false; // Reset scanning state

                Intent intent = new Intent("com.clj.blesample.ACTION_DEVICE_CONNECTED");
                intent.putExtra("device", bleDevice); // Pass the device object
                intent.putExtra("connect", true); // Pass the device object
                sendBroadcast(intent);
            }

            @Override
            public void onDisConnected(boolean isActiveDisConnected, BleDevice device, BluetoothGatt gatt, int status) {
                Log.d(TAG, "Disconnected from BLE device");
                if (isActiveDisConnected) {
                    Intent intent = new Intent("com.clj.blesample.ACTION_DEVICE_CONNECTED");
                    intent.putExtra("device", bleDevice); // Pass the device object
                    intent.putExtra("connect", false); // Pass the device object
                    sendBroadcast(intent);
                    //handler.post(() -> Toast.makeText(BleForegroundService.this, "Disconnected", Toast.LENGTH_SHORT).show());
                }
                // Optionally, start scanning for the device again after disconnection
                isScanning = false; // Reset scanning state
                if (somethingWrong)
                {
                    handler.post(() -> Toast.makeText(BleForegroundService.this, "Sending emergency data", Toast.LENGTH_SHORT).show());
                    somethingWrong = false;
                    try {
                        sendDataToApi(); // Send data to the API
                    } catch (JSONException e) {
                        e.printStackTrace();
                    }

                    handler.removeCallbacks(dataSender);
                    handler.postDelayed(dataSender, PERIODIC_INTERVAL);
                }
            }
        });
    }

    private Runnable dataSender = new Runnable() {
        @Override
        public void run() {
            try {
                sendDataToApi(); // Send data to the API
            } catch (JSONException e) {
                e.printStackTrace();
            }
            handler.postDelayed(this, PERIODIC_INTERVAL); // Schedule the next execution
        }
    };
    public static List<JSONObject> parseSensorData(String data) throws JSONException {
        // Define regex patterns for S...E blocks and values
        String blockPattern = "--S--(.*?)--E";
        String accelPattern = "A(\\d+),(-?\\d+\\.\\d*|\\d+),(-?\\d+\\.\\d*|\\d+),(-?\\d+\\.\\d*|\\d+)";
        String redIrPattern = "O(\\d+),(-?\\d+\\.\\d*|\\d+),(-?\\d+\\.\\d*|\\d+)";
        String tempPattern = "T(\\d+),(-?\\d+\\.\\d*|\\d+),(-?\\d+\\.\\d*|\\d+)";

        List<JSONObject> allBlocksData = new ArrayList<>();

        // Find all blocks between S and E
        Pattern blockRegex = Pattern.compile(blockPattern, Pattern.DOTALL);
        Matcher blockMatcher = blockRegex.matcher(data);

        while (blockMatcher.find()) {
            String blockData = blockMatcher.group(1);

            // Initialize structures for parsed data
            JSONObject accelerometer = new JSONObject();
            JSONObject redIr = new JSONObject();
            JSONObject temperature = new JSONObject();

            // Extract and store accelerometer values
            Pattern accelRegex = Pattern.compile(accelPattern);
            Matcher accelMatcher = accelRegex.matcher(blockData);
            while (accelMatcher.find()) {
                int index = Integer.parseInt(accelMatcher.group(1));
                double x = Double.parseDouble(accelMatcher.group(2));
                double y = Double.parseDouble(accelMatcher.group(3));
                double z = Double.parseDouble(accelMatcher.group(4));

                JSONObject values = new JSONObject();
                values.put("x", x);
                values.put("y", y);
                values.put("z", z);
                accelerometer.put(String.valueOf(index), values);
            }

            // Extract and store Red and IR values
            Pattern redIrRegex = Pattern.compile(redIrPattern);
            Matcher redIrMatcher = redIrRegex.matcher(blockData);
            while (redIrMatcher.find()) {
                int index = Integer.parseInt(redIrMatcher.group(1));
                int red = Integer.parseInt(redIrMatcher.group(2));
                int ir = Integer.parseInt(redIrMatcher.group(3));

                JSONObject values = new JSONObject();
                values.put("red", red);
                values.put("ir", ir);
                redIr.put(String.valueOf(index), values);
            }

            // Extract and store temperature values
            Pattern tempRegex = Pattern.compile(tempPattern);
            Matcher tempMatcher = tempRegex.matcher(blockData);
            while (tempMatcher.find()) {
                int index = Integer.parseInt(tempMatcher.group(1));
                double ambientTemp = Double.parseDouble(tempMatcher.group(2));
                double bodyTemp = Double.parseDouble(tempMatcher.group(3));

                double slopeAmbient = 0.2286;       // For ambient temperature
                double interceptAmbient = 12.34;    // For ambient temperature adjustment
                double slopeBody = 1.13;          // For body temperature
                double interceptBody = 0.0;      // For body temperature adjustment

                double calibratedAmbient = (ambientTemp * slopeAmbient) + interceptAmbient;
                double calibratedBody = (bodyTemp * slopeBody) + interceptBody;

                JSONObject values = new JSONObject();
                values.put("ambient", calibratedAmbient);
                values.put("body", calibratedBody);
                temperature.put(String.valueOf(index), values);
            }

            // Combine results into a single JSON object
            JSONObject parsedData = new JSONObject();
            parsedData.put("accelerometer", accelerometer);
            parsedData.put("red_ir", redIr);
            parsedData.put("temperature", temperature);

            allBlocksData.add(parsedData);
        }

        return allBlocksData;
    }

    // --- Digital filter pipeline ---
    // Applies the three digital filters in-place to parsed sensor blocks:
    //   • PPG (red / IR):  3 Hz LP → 0.5–2.5 Hz BP  (series cascade)
    //   • Accelerometer:   0.2 Hz HP  (gravity removal)
    private void applyFilters(List<JSONObject> blocks) {
        for (JSONObject block : blocks) {
            try {
                // --- Reset filter state between non-contiguous blocks ---
                lpFilterRed.reset(); lpFilterIR.reset();
                bpHighRed.reset();   bpHighIR.reset();
                bpLowRed.reset();    bpLowIR.reset();
                hpFilterX.reset();   hpFilterY.reset(); hpFilterZ.reset();

                // --- Filter PPG (red & IR) ---
                Object redIrObj = block.opt("red_ir");
                if (redIrObj instanceof JSONObject) {
                    JSONObject redIrJson = (JSONObject) redIrObj;

                    // Sort by index to ensure temporal order
                    List<Integer> sortedKeys = new ArrayList<>();
                    java.util.Iterator<String> keys = redIrJson.keys();
                    while (keys.hasNext()) {
                        sortedKeys.add(Integer.parseInt(keys.next()));
                    }
                    java.util.Collections.sort(sortedKeys);

                    for (int idx : sortedKeys) {
                        JSONObject vals = redIrJson.optJSONObject(String.valueOf(idx));
                        if (vals == null) continue;

                        // Red channel: 3 Hz LP → 0.5 Hz HP → 2.5 Hz LP
                        double red = vals.optDouble("red");
                        red = lpFilterRed.process(red);
                        red = bpHighRed.process(red);
                        red = bpLowRed.process(red);
                        vals.put("red", (int) Math.round(red));

                        // IR channel: same cascade
                        double ir = vals.optDouble("ir");
                        ir = lpFilterIR.process(ir);
                        ir = bpHighIR.process(ir);
                        ir = bpLowIR.process(ir);
                        vals.put("ir", (int) Math.round(ir));
                    }
                }

                // --- Filter accelerometer (X, Y, Z) ---
                Object accelObj = block.opt("accelerometer");
                if (accelObj instanceof JSONObject) {
                    JSONObject accelJson = (JSONObject) accelObj;

                    List<Integer> sortedKeys = new ArrayList<>();
                    java.util.Iterator<String> keys = accelJson.keys();
                    while (keys.hasNext()) {
                        sortedKeys.add(Integer.parseInt(keys.next()));
                    }
                    java.util.Collections.sort(sortedKeys);

                    for (int idx : sortedKeys) {
                        JSONObject vals = accelJson.optJSONObject(String.valueOf(idx));
                        if (vals == null) continue;

                        vals.put("x", hpFilterX.process(vals.optDouble("x")));
                        vals.put("y", hpFilterY.process(vals.optDouble("y")));
                        vals.put("z", hpFilterZ.process(vals.optDouble("z")));
                    }
                }
            } catch (Exception e) {
                Log.e(TAG, "Filter error on block: " + e.getMessage());
            }
        }
    }

    private void sendDataToApi() throws JSONException {
        if (collectedData.length() == 0) {
            Log.d(TAG, "No data to send, skipping API call.");
            return; // Exit the method if collectedData is empty
        }

        String dataToSend;
        synchronized (this) {
            int lastE = collectedData.lastIndexOf("--E");
            if (lastE == -1) {
                Log.d(TAG, "No complete block to send yet.");
                return; 
            }
            int extractEnd = lastE + 3;
            dataToSend = collectedData.substring(0, extractEnd);
            collectedData.delete(0, extractEnd);
        }

        List<JSONObject> sensorDataList = parseSensorData(dataToSend);
        applyFilters(sensorDataList); // Apply digital filters (3 Hz LP + 0.5–2.5 Hz BP on PPG, 0.2 Hz HP on accel)

        // Create the nested JSON object
        JSONObject payload = new JSONObject();
        try {
            payload.put("recipient", phoneNumber);
            payload.put("message", sensorDataList.toString());
        } catch (JSONException e) {
            e.printStackTrace();
            return; // Exit if there's an error in creating the JSON object
        }

        OkHttpClient client = new OkHttpClient.Builder()
                .connectTimeout(10, TimeUnit.SECONDS)
                .writeTimeout(10, TimeUnit.SECONDS)
                .readTimeout(30, TimeUnit.SECONDS)
                .build();

        String jsonString = payload.toString(); // Convert the nested JSON to a string
        Log.d(TAG, "Sending data: " + jsonString);

        RequestBody body = RequestBody.create(
                jsonString,
                MediaType.parse("application/json; charset=utf-8")
        );

        Request request = new Request.Builder()
                .url("https://simple-test-server.vercel.app/api")
                .post(body)
                .build();

        Request request2 = new Request.Builder()
                .url("https://whatsapp-server-vugv.onrender.com/v1/sensors")
                .post(body)
                .build();

        client.newCall(request).enqueue(new Callback() {
            @Override
            public void onFailure(@NonNull Call call, @NonNull IOException e) {

            }

            @Override
            public void onResponse(@NonNull Call call, @NonNull Response response) throws IOException {

            }
        });

        client.newCall(request2).enqueue(new Callback() {
            @Override
            public void onFailure(Call call, IOException e) {
                e.printStackTrace();
                Log.e(TAG, "Failed to send data: " + e.getMessage());
//                handler.post(() -> Toast.makeText(BleForegroundService.this, "api on failure", Toast.LENGTH_SHORT).show());
            }

            @Override
            public void onResponse(Call call, Response response) throws IOException {
                if (response.isSuccessful()) {
                    counter += 1;
                    // Data successfully sent
                    Log.d(TAG, "Data sent successfully, Response: " + response.body().string());
//                    soundPool.play(soundId, 1, 1, 0, 0, 1); // Play the sound
                } else {
//                    handler.post(() -> Toast.makeText(BleForegroundService.this, "api response failed", Toast.LENGTH_SHORT).show());
                    Log.e(TAG, "API Response Failed: " + response.code());
                }
            }
        });
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        handler.removeCallbacks(dataSender); // Stop periodic data sending
        handler.removeCallbacks(scanRunnable); // Stop periodic scanning
        handler.removeCallbacks(soundRunnable);
        Log.d(TAG, "Service destroyed and data sending stopped.");
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception e){
            e.printStackTrace();
        }
    }
}
