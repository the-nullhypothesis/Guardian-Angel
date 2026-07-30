package com.clj.blesample;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.ProgressDialog;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothGatt;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Log;
import android.view.View;
import android.view.animation.Animation;
import android.view.animation.AnimationUtils;
import android.view.animation.LinearInterpolator;
import android.widget.Button;
import android.widget.EditText;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.Switch;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import androidx.appcompat.widget.Toolbar;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.clj.blesample.adapter.DeviceAdapter;
import com.clj.blesample.comm.ObserverManager;
import com.clj.blesample.operation.BleForegroundService;
import com.clj.blesample.operation.OperationActivity;
import com.clj.fastble.BleManager;
import com.clj.fastble.callback.BleGattCallback;
import com.clj.fastble.callback.BleScanCallback;
import com.clj.fastble.data.BleDevice;
import com.clj.fastble.exception.BleException;
import com.clj.fastble.scan.BleScanRuleConfig;
import com.google.firebase.FirebaseApp;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.database.DataSnapshot;
import com.google.firebase.database.DatabaseError;
import com.google.firebase.database.DatabaseReference;
import com.google.firebase.database.FirebaseDatabase;
import com.google.firebase.database.ValueEventListener;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;

import android.media.AudioAttributes;
import android.media.SoundPool;

/** @noinspection FieldCanBeLocal, unused , CommentedOutCode */
public class MainActivity extends AppCompatActivity implements View.OnClickListener {

    private static final String TAG = MainActivity.class.getSimpleName();
    private static final int REQUEST_CODE_OPEN_GPS = 1;
    private static final int REQUEST_CODE_PERMISSION_LOCATION = 2;
    private static final int REQUEST_CODE_BLUETOOTH_PERMISSIONS = 3;
    private static final int REQUEST_CODE_POST_NOTIFICATIONS = 4;

    private LinearLayout layout_setting;
    private TextView txt_setting;
    private Button btn_scan;
    private EditText et_name, et_mac, et_uuid, phone_number;
    private Switch sw_auto;
    private ImageView img_loading;

    private Animation operatingAnim;
    private DeviceAdapter mDeviceAdapter;
    private ProgressDialog progressDialog;

    private DatabaseReference databaseReference;

    private SoundPool soundPool;
    private int soundId;

    private final BroadcastReceiver deviceConnectedReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            // Check if the correct action is received
            if ("com.clj.blesample.ACTION_DEVICE_CONNECTED".equals(intent.getAction())) {
                BleDevice connectedDevice = intent.getParcelableExtra("device");
                Boolean connected = intent.getBooleanExtra("connect", false);
                if (connectedDevice != null) {
                    if (connected)
                    {
                        // Update the device list in the adapter
                        mDeviceAdapter.addDevice(connectedDevice);
                        mDeviceAdapter.notifyDataSetChanged(); // Refresh the ListView
                    }
                    else
                    {
                        mDeviceAdapter.removeDevice(connectedDevice);
                        mDeviceAdapter.notifyDataSetChanged(); // Refresh the ListView
                    }
                }
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        FirebaseApp.initializeApp(this);
        setContentView(R.layout.activity_main);
        initView();
        initBroadcast();
        if (!checkAllPermissions()) {
            btn_scan.setText(getString(R.string.start_scan));
        };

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

        BleManager.getInstance().init(getApplication());
        BleManager.getInstance()
                .enableLog(true)
                .setReConnectCount(1, 5000)
                .setConnectOverTime(20000)
                .setOperateTimeout(5000);

        FirebaseUser currentUser = FirebaseAuth.getInstance().getCurrentUser();
        if (currentUser != null) {
//            btn_scan.setText(getString(R.string.starting_scan));
//            databaseReference = FirebaseDatabase.getInstance().getReference("users").child(currentUser.getUid());
            databaseReference = FirebaseDatabase.getInstance().getReference("Users").child(currentUser.getUid());

            fetchUserDetails();

            // Fetch stored MAC address
//            databaseReference.child("ble_mac").addListenerForSingleValueEvent(new ValueEventListener() {
//                @Override
//                public void onDataChange(@NonNull DataSnapshot snapshot) {
//                    if (snapshot.exists()) {
//                        String bleMac = snapshot.getValue(String.class);
//                        Toast.makeText(MainActivity.this, "Scanning for MAC: " + bleMac, Toast.LENGTH_SHORT).show();
//                        et_mac.setText(bleMac);
//                        sw_auto.setChecked(true);
//                        invokeBtnScan();
//                    } else {
//                        Toast.makeText(MainActivity.this, "No saved MAC address found.", Toast.LENGTH_SHORT).show();
//                        invokeBtnScan();
//                    }
//                }
//
//                @Override
//                public void onCancelled(@NonNull DatabaseError error) {
//                    Toast.makeText(MainActivity.this, "Failed to fetch BLE MAC", Toast.LENGTH_SHORT).show();
//                }
//            });
        } else {
            Toast.makeText(MainActivity.this, "No user signed in.", Toast.LENGTH_SHORT).show();
        }

        ImageView imageView = findViewById(R.id.logout);
        imageView.setOnClickListener(v -> {
            FirebaseAuth.getInstance().signOut(); // Sign out from Firebase

            // Start the login activity
            Intent intent = new Intent(getApplicationContext(), Login.class);
            intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            finish(); // Close the current activity
        });

        ImageView quitView = findViewById(R.id.quit);
        quitView.setOnClickListener(v -> {
            try {
                mDeviceAdapter.clearConnectedDevice();
                mDeviceAdapter.notifyDataSetChanged();
                Intent serviceIntent = new Intent(MainActivity.this, BleForegroundService.class);
                stopService(serviceIntent);
            } catch (Exception e) {
                Log.d(TAG, "Failed to stop service: " + e.getMessage());
            }
        });
    }

    private HashMap<String, Object> userInformation = new HashMap<>();

    private void fetchUserDetails() {
        // Fetch user details and store them in the userInformation map
//        String[] keys = {"phoneNumber", "ble_mac", "age", "height", "weight", "heartHistory", "bloodPressure", "bloodSugar"};
        String[] keys = {"phone", "ble_mac" };

        for (String key : keys) {
            databaseReference.child(key).addListenerForSingleValueEvent(new ValueEventListener() {
                @Override
                public void onDataChange(@NonNull DataSnapshot snapshot) {
                    if (snapshot.exists()) {
                        Object value = snapshot.getValue();
                        userInformation.put(key, value);
                        Log.d(TAG, key + ": " + value);

                        // Show Toast for user-friendly feedback
//                        Toast.makeText(MainActivity.this, key + ": " + value, Toast.LENGTH_SHORT).show();

                        // Update UI for specific fields
                        if (key.equals("phone")) {
                            phone_number.setText(value != null ? value.toString() : "");
                        } else if (key.equals("ble_mac")) {
                            et_mac.setText(value != null ? value.toString() : "");
                            sw_auto.setChecked(value != null);
                            invokeBtnScan(); // Start scan if MAC exists
                        }
                    } else {
                        Log.d(TAG, "No value found for key: " + key);
//                        Toast.makeText(MainActivity.this, "No saved value for " + key, Toast.LENGTH_SHORT).show();
                    }
                }

                @Override
                public void onCancelled(@NonNull DatabaseError error) {
                    Log.e(TAG, "Failed to fetch value for key: " + key, error.toException());
//                    Toast.makeText(MainActivity.this, "Failed to fetch " + key, Toast.LENGTH_SHORT).show();
                }
            });
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
        checkAllPermissions();
        showConnectedDevice();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        BleManager.getInstance().disconnectAllDevice();
        BleManager.getInstance().destroy();
        Intent serviceIntent = new Intent(MainActivity.this, BleForegroundService.class);
        stopService(serviceIntent);
    }

    /* code to invoke the start/stop scanning button */

    private void invokeBtnScan() {
        try {
            if (!checkAllPermissions())
            {
                return;
            }

            BluetoothAdapter bluetoothAdapter = BluetoothAdapter.getDefaultAdapter();
            if (bluetoothAdapter == null || !bluetoothAdapter.isEnabled()) {
                // Bluetooth is not supported or is off
                Toast.makeText(this, "Please turn Bluetooth on", Toast.LENGTH_SHORT).show();
                btn_scan.setText(getString(R.string.start_scan));
                return; // Stop the method if Bluetooth is off
            }

            if (btn_scan.getText().equals(getString(R.string.start_scan)) || btn_scan.getText().equals(getString(R.string.starting_scan))) {
                startScan();
            } else if (btn_scan.getText().equals(getString(R.string.stop_scan))) {
                BleManager.getInstance().cancelScan();
            }
        } catch (Exception e) {
            Toast.makeText(this, "Please grant Bluetooth permissions", Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    public void onClick(View v) {
        invokeBtnScan();
    }

    @SuppressLint("UnspecifiedRegisterReceiverFlag")
    private void initBroadcast() {
        IntentFilter filter = new IntentFilter("com.clj.blesample.ACTION_DEVICE_CONNECTED");
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            // For Android Oreo (API 26) and above, use the RESTRICTED receiver flag
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                // For Android 13 and above, use the Context.RECEIVER_NOT_EXPORTED flag
                registerReceiver(deviceConnectedReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                // For devices below Android 13 (API 33), register without the export flag
                registerReceiver(deviceConnectedReceiver, filter);
            }
        }
    }

    private void initView() {
        Toolbar toolbar = findViewById(R.id.toolbar);
        setSupportActionBar(toolbar);

        btn_scan = findViewById(R.id.btn_scan);
        btn_scan.setText(getString(R.string.start_scan));
        btn_scan.setOnClickListener(this);

        et_name = findViewById(R.id.et_name);
        et_mac = findViewById(R.id.et_mac);
        et_uuid = findViewById(R.id.et_uuid);
        sw_auto = findViewById(R.id.sw_auto);
        phone_number = findViewById(R.id.phone_number);

        layout_setting = findViewById(R.id.layout_setting);
        txt_setting = findViewById(R.id.txt_setting);
        txt_setting.setOnClickListener(this);
        layout_setting.setVisibility(View.GONE);
        txt_setting.setText(getString(R.string.expand_search_settings));

        img_loading = findViewById(R.id.img_loading);
        operatingAnim = AnimationUtils.loadAnimation(this, R.anim.rotate);
        operatingAnim.setInterpolator(new LinearInterpolator());
        progressDialog = new ProgressDialog(this);
        progressDialog.setMessage("Connecting...");
        progressDialog.setCancelable(false);

        mDeviceAdapter = new DeviceAdapter(this);
        mDeviceAdapter.setOnDeviceClickListener(new DeviceAdapter.OnDeviceClickListener() {
            @Override
            public void onConnect(BleDevice bleDevice) {
                if (!BleManager.getInstance().isConnected(bleDevice)) {
                    BleManager.getInstance().cancelScan();
                    connect(bleDevice);
                }
            }

            @Override
            public void onDisConnect(final BleDevice bleDevice) {
                if (BleManager.getInstance().isConnected(bleDevice)) {
                    BleManager.getInstance().disconnect(bleDevice);
//                    Intent serviceIntent = new Intent(MainActivity.this, BleForegroundService.class);
//                    stopService(serviceIntent);
                }
            }

            @Override
            public void onDetail(BleDevice bleDevice) {
                if (BleManager.getInstance().isConnected(bleDevice)) {
                    Intent intent = new Intent(MainActivity.this, OperationActivity.class);
                    intent.putExtra(OperationActivity.KEY_DATA, bleDevice);
                    startActivity(intent);
                }
            }
        });
        ListView listView_device = findViewById(R.id.list_device);
        listView_device.setAdapter(mDeviceAdapter);
    }

    private void showConnectedDevice() {
        List<BleDevice> deviceList = BleManager.getInstance().getAllConnectedDevice();
        mDeviceAdapter.clearConnectedDevice();
        for (BleDevice bleDevice : deviceList) {
            mDeviceAdapter.addDevice(bleDevice);
        }
        mDeviceAdapter.notifyDataSetChanged();
    }

    /* Code to start scanning */

    private void startScan() {

        BluetoothAdapter bluetoothAdapter = BluetoothAdapter.getDefaultAdapter();
        if (bluetoothAdapter == null || !bluetoothAdapter.isEnabled()) {
            // Bluetooth is not supported or is off
            Toast.makeText(this, "Please turn Bluetooth on", Toast.LENGTH_SHORT).show();
            return; // Stop the method if Bluetooth is off
        }

        BleScanRuleConfig scanRuleConfig = new BleScanRuleConfig.Builder()
                .setScanTimeOut(30000) // Set timeout to 30 seconds (30000 ms)
                .build();

        BleManager.getInstance().initScanRule(scanRuleConfig);

        BleManager.getInstance().scan(new BleScanCallback() {
            @Override
            public void onScanStarted(boolean success) {
                mDeviceAdapter.clearScanDevice();
                mDeviceAdapter.notifyDataSetChanged();
                img_loading.startAnimation(operatingAnim);
                img_loading.setVisibility(View.VISIBLE);
                btn_scan.setText(getString(R.string.stop_scan));
            }

            @Override
            public void onLeScan(BleDevice bleDevice) {
                super.onLeScan(bleDevice);
            }

            @Override
            public void onScanning(BleDevice bleDevice) {
                // Automatically connect if the MAC address matches
                String macAddress = et_mac.getText() != null ? et_mac.getText().toString() : "";
                if (!macAddress.isEmpty() && macAddress.equals(bleDevice.getMac()))
                {
                    mDeviceAdapter.clearScanDevice();
                    mDeviceAdapter.notifyDataSetChanged();
                    BleManager.getInstance().cancelScan(); // Stop scanning
                    img_loading.clearAnimation();
                    img_loading.setVisibility(View.INVISIBLE);
                    btn_scan.setText(getString(R.string.start_scan));
                    connect(bleDevice); // Connect to the device
                }

                if (bleDevice.getName() != null && bleDevice.getName().startsWith("BT05")) {
                    mDeviceAdapter.addDevice(bleDevice);
                    mDeviceAdapter.notifyDataSetChanged();
                }
            }

            @Override
            public void onScanFinished(List<BleDevice> scanResultList) {
                img_loading.clearAnimation();
                img_loading.setVisibility(View.INVISIBLE);
                btn_scan.setText(getString(R.string.start_scan));
            }
        });
    }

    /* Code to connect to a Ble Device */

    private void connect(final BleDevice bleDevice) {
        BleManager.getInstance().connect(bleDevice, new BleGattCallback() {
            @Override
            public void onStartConnect() {
                progressDialog.show();
            }

            @Override
            public void onConnectFail(BleDevice bleDevice, BleException exception) {
                img_loading.clearAnimation();
                img_loading.setVisibility(View.INVISIBLE);
                btn_scan.setText(getString(R.string.start_scan));
                progressDialog.dismiss();
                Toast.makeText(MainActivity.this, getString(R.string.connect_fail), Toast.LENGTH_LONG).show();
            }

            @Override
            public void onConnectSuccess(BleDevice bleDevice, BluetoothGatt gatt, int status) {
                progressDialog.dismiss();
                mDeviceAdapter.addDevice(bleDevice);
                mDeviceAdapter.notifyDataSetChanged();

                Toast.makeText(MainActivity.this, "Connection successful", Toast.LENGTH_LONG).show();
//                soundPool.play(soundId, 1, 1, 0, 0, 1); // Play the sound

                // **New code to store connected device MAC in the database**
                String macAddress = bleDevice.getMac(); // Get MAC address
                if (macAddress != null) {
                    databaseReference.child("ble_mac").setValue(macAddress)
                            .addOnSuccessListener(aVoid -> Toast.makeText(MainActivity.this, "MAC address stored successfully", Toast.LENGTH_SHORT).show())
                            .addOnFailureListener(e -> Toast.makeText(MainActivity.this, "Failed to store MAC address", Toast.LENGTH_SHORT).show());
                }

                String phoneNumber = phone_number.getText().toString();

                requestIgnoreBatteryOptimizations();

                Intent serviceIntent = new Intent(MainActivity.this, BleForegroundService.class);
                serviceIntent.putExtra("device", bleDevice);
                serviceIntent.putExtra("phone", phoneNumber); // Add phone number
                serviceIntent.putExtra("user_info", new HashMap<>(userInformation)); // Pass the HashMap
                ContextCompat.startForegroundService(MainActivity.this, serviceIntent);
            }

            @Override
            public void onDisConnected(boolean isActiveDisConnected, BleDevice bleDevice, BluetoothGatt gatt, int status) {
                progressDialog.dismiss();

                if (isActiveDisConnected) {
                    Toast.makeText(MainActivity.this, getString(R.string.active_disconnected), Toast.LENGTH_LONG).show();
                    mDeviceAdapter.removeDevice(bleDevice);
                    mDeviceAdapter.notifyDataSetChanged();
                    Intent serviceIntent = new Intent(MainActivity.this, BleForegroundService.class);
                    stopService(serviceIntent);
                } else {
//                    Toast.makeText(MainActivity.this, "disconnected else", Toast.LENGTH_LONG).show();
                    ObserverManager.getInstance().notifyObserver(bleDevice);
                }

//                Intent serviceIntent = new Intent(MainActivity.this, BleForegroundService.class);
//                stopService(serviceIntent);
            }

        });
    }

    /* Code to check for and request permissions */

    private boolean checkAllPermissions() {
        requestIgnoreBatteryOptimizations();
        return checkPermissions();
    }

    private boolean checkPermissions() {
        Log.d(TAG, "in checkPermissions");

        BluetoothAdapter bluetoothAdapter = BluetoothAdapter.getDefaultAdapter();
        if (bluetoothAdapter == null) {
            Toast.makeText(this, "Bluetooth not supported on this device", Toast.LENGTH_LONG).show();
            return false;
        }

        if (!bluetoothAdapter.isEnabled()) {
            Toast.makeText(this, getString(R.string.please_open_blue), Toast.LENGTH_LONG).show();
            return false;
        }

        if (!checkGPSIsOpen())
        {
            Toast.makeText(this, getString(R.string.please_open_location), Toast.LENGTH_LONG).show();
            return false;
        }

        @SuppressLint("InlinedApi")
        String[] permissions = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.POST_NOTIFICATIONS,
                Manifest.permission.BLUETOOTH_SCAN,
                Manifest.permission.BLUETOOTH_CONNECT,
        };

        Log.d(TAG, "adding permissions to denied list");
        List<String> permissionDeniedList = new ArrayList<>();
        for (String permission : permissions) {
            int permissionCheck = ContextCompat.checkSelfPermission(this, permission);
            if (permissionCheck != PackageManager.PERMISSION_GRANTED) {
                permissionDeniedList.add(permission);
                Log.d(TAG, "Adding permission: " + permission + " to denied list");
            }
        }

        if (!permissionDeniedList.isEmpty()) {
            String[] deniedPermissions = permissionDeniedList.toArray(new String[0]);
            Log.d(TAG, "Requesting permissions: " + permissionDeniedList);
            ActivityCompat.requestPermissions(this, deniedPermissions, REQUEST_CODE_BLUETOOTH_PERMISSIONS);
        }
        return true;
    }

    @Override
    public final void onRequestPermissionsResult(int requestCode,
                                                 @NonNull String[] permissions,
                                                 @NonNull int[] grantResults) {
        Log.d(TAG, "in onRequestPermissionsResult");
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_CODE_BLUETOOTH_PERMISSIONS) {
            Log.d(TAG, "Bluetooth Permissions!!!");
            if (grantResults.length > 0) {
                boolean allGranted = true;
                for (int grantResult : grantResults) {
                    if (grantResult != PackageManager.PERMISSION_GRANTED) {
                        allGranted = false;
                        break;
                    }
                }
                if (allGranted) {
                    Log.d(TAG, "Bluetooth permissions granted");
                    startScan();
                }
//                else {
//                    Toast.makeText(this, getString(R.string.permission_denied), Toast.LENGTH_LONG).show();
//                }
            }
        }
    }

    public void requestIgnoreBatteryOptimizations() {
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);

        if (!pm.isIgnoringBatteryOptimizations(getPackageName())) {
            @SuppressLint("BatteryLife")
            Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
            intent.setData(Uri.parse("package:" + getPackageName()));
            startActivity(intent);
        }
//            else {
//                Toast.makeText(this, "Battery optimization is already ignored for this app", Toast.LENGTH_SHORT).show();
//            }
    }

    private boolean checkGPSIsOpen() {
        Log.d(TAG, "in check location");
        LocationManager locationManager = (LocationManager) this.getSystemService(Context.LOCATION_SERVICE);
        if (locationManager == null)
            return false;
        return locationManager.isProviderEnabled(android.location.LocationManager.GPS_PROVIDER);
    }
}
