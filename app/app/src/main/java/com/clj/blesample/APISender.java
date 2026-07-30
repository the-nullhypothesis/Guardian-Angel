package com.clj.blesample;

import android.content.Intent;
import android.os.Bundle;
import android.widget.Button;
import android.widget.TextView;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;
import okhttp3.Call;
import okhttp3.Callback;
import okhttp3.MediaType;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.RequestBody;
import okhttp3.Response;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.IOException;
import java.util.concurrent.TimeUnit;

public class APISender extends AppCompatActivity {
    private TextView textView;
    private static final String URL = "https://simple-test-server.vercel.app/api";
    private static final OkHttpClient client = new OkHttpClient.Builder()
            .connectTimeout(10, TimeUnit.SECONDS)
            .writeTimeout(10, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .build();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_apicall);

        textView = findViewById(R.id.dataSent);
        Button goBackButton = findViewById(R.id.goBackButton);
        Button sendDataButton = findViewById(R.id.sendDataButton);

        goBackButton.setOnClickListener(v -> {
            // Navigate back to the main page (could be another activity or finishing current)
            Intent intent = new Intent(APISender.this, MainActivity.class);
            startActivity(intent);
            finish();
        });

        sendDataButton.setOnClickListener(v -> {
            try {
                JSONObject jsonData = createData();
                textView.setText(jsonData.toString(2));
                sendPostRequest(jsonData);
                Toast.makeText(APISender.this, "Send Button Clicked", Toast.LENGTH_SHORT).show();
            } catch (JSONException e) {
                e.printStackTrace();
                Toast.makeText(APISender.this, "Failed to create JSON data", Toast.LENGTH_SHORT).show();
            }
        });
    }

    private JSONObject createData() throws JSONException {
        JSONObject jsonObject = new JSONObject();
        jsonObject.put("chat_id", 7194910082L);

        JSONArray dataArray = new JSONArray();

        double[][] data = {
                {0.78, 0.67, 12.32}, {0.78, 0.63, 12.36}, {0.71, 1.49, 12.2}, {2.0, 0.04, 12.43},
                {1.26, -0.16, 12.71}, {1.06, 0.47, 10.94}, {1.26, 1.18, 12.04}, {-0.12, 1.02, 13.26},
                {3.06, 0.63, 12.2}, {-0.86, 0.63, 12.59}, {2.75, 0.27, 12.0}, {0.08, 0.71, 11.85},
                {0.98, -0.16, 11.53}, {1.96, 0.2, 12.36}, {0.78, 0.31, 13.93}, {1.18, 0.04, 18.71},
                {0.2, 0.39, 14.87}, {0.94, -1.06, 16.67}, {1.1, -0.94, 17.02}, {1.37, -0.51, 18.04},
                {1.14, -0.08, 16.12}, {1.33, -0.12, 14.67}, {1.41, 0.04, 13.38}, {1.73, -1.29, 13.45},
                {1.33, -0.2, 11.69}, {1.26, -0.55, 11.1}, {1.33, -0.75, 10.04}, {1.22, -0.86, 9.18},
                {1.18, -0.51, 8.24}, {0.9, -0.39, 6.79}, {0.82, -0.94, 7.85}, {0.35, -0.75, 6.67},
                {0.59, -0.24, 8.43}, {0.47, 0.35, 11.1}, {0.86, -0.98, 17.3}, {0.71, -1.37, 18.01},
                {1.1, -1.1, 16.67}, {1.29, -0.24, 14.36}, {0.82, -0.04, 9.57}, {0.98, -0.98, 8.71},
                {0.16, -0.31, 9.81}, {0.82, -0.04, 11.61}, {0.86, 0.82, 12.75}, {0.35, 0.39, 10.4},
                {0.27, -0.04, 8.12}, {0.47, 0.31, 9.45}, {0.51, 0.63, 9.26}, {0.35, -0.12, 10.83},
                {0.04, 0.04, 11.81}, {0.2, 0.08, 12.98}, {0.16, -0.31, 14.91}, {0.63, -0.43, 15.77},
                {0.35, -0.04, 16.0}, {0.39, -0.08, 15.34}, {0.51, -0.08, 15.53}, {0.55, 0.04, 15.02},
                {0.43, -0.47, 15.1}, {0.63, -0.43, 12.63}, {0.55, 0.27, 10.47}, {0.24, -0.12, 9.89},
                {0.27, -0.04, 9.1}, {0.31, 0.43, 9.49}, {0.51, 0.94, 9.14}, {1.06, 0.31, 9.34},
                {0.43, 0.08, 9.26}, {1.06, -0.43, 11.26}, {1.45, -0.67, 11.77}, {0.82, -2.43, 11.02},
                {0.63, 0.24, 10.47}, {0.47, 0.27, 10.55}, {0.35, 0.59, 9.14}, {0.43, 0.31, 8.98},
                {2.2, 1.37, 12.87}, {0.82, 0.67, 12.32}, {0.78, 0.71, 12.36}, {0.82, 0.67, 12.32},
                {0.78, 0.71, 12.4}, {0.78, 0.67, 12.4}, {0.82, 0.67, 12.32}, {0.78, 0.67, 12.32},
                {0.78, 0.71, 12.32}, {0.78, 0.67, 12.28}, {0.78, 0.71, 12.36}, {0.75, 0.67, 12.36},
                {0.78, 0.67, 12.36}, {0.78, 0.67, 12.4}, {0.78, 0.63, 12.32}, {0.78, 0.67, 12.28},
                {0.78, 0.67, 12.4}, {0.78, 0.71, 12.36}, {0.82, 0.67, 12.36}, {0.78, 0.63, 12.36},
                {0.78, 0.67, 12.32}, {0.78, 0.63, 12.32}, {0.78, 0.67, 12.28}, {0.78, 0.67, 12.4},
                {0.75, 0.67, 12.4}, {0.75, 0.63, 12.32}, {0.75, 0.67, 12.43}, {0.78, 0.67, 12.36},
                {0.78, 0.67, 12.36}, {0.78, 0.71, 12.32}, {0.78, 0.67, 12.28}, {0.78, 0.63, 12.32},
                {0.75, 0.67, 12.4}, {0.75, 0.67, 12.36}, {0.78, 0.71, 12.4}, {0.82, 0.67, 12.28},
                {0.78, 0.67, 12.32}, {0.82, 0.63, 12.32}, {0.75, 0.67, 12.24}, {0.78, 0.67, 12.32},
                {0.75, 0.63, 2.12}, {1.96, 2.04, 2.12}, {1.96, 2.0, 2.12}
        };

        int stepCount = countSteps(data, 1.0, 5);

//        for (double[] row : data) {
//            JSONObject dataObject = new JSONObject();
//            dataObject.put("X", row[0]);
//            dataObject.put("Y", row[1]);
//            dataObject.put("Z", row[2]);
//            dataArray.put(dataObject);
//        }

        //process and send step count instead of xyz data
        //add other data (temperature and spo2 and heart rate)
        JSONObject dataObject = new JSONObject();
        dataObject.put("steps", stepCount);
        dataArray.put(dataObject);
        jsonObject.put("data", dataArray);
        return jsonObject;
    }

    private void sendPostRequest(JSONObject jsonData) {
        RequestBody body = RequestBody.create(jsonData.toString(), MediaType.get("application/json; charset=utf-8"));
        Request request = new Request.Builder()
                .url(URL)
                .post(body)
                .build();

        client.newCall(request).enqueue(new Callback() {
            @Override
            public void onFailure(@NonNull Call call, @NonNull IOException e) {
                runOnUiThread(() -> Toast.makeText(APISender.this, "Request failed", Toast.LENGTH_SHORT).show());
            }

            @Override
            public void onResponse(@NonNull Call call, @NonNull Response response) throws IOException {
                if (response.isSuccessful()) {
                    final String responseBody = response.body() != null ? response.body().string() : "";
                    runOnUiThread(() -> {
                        textView.setText(responseBody);
                        Toast.makeText(APISender.this, "Response code: " + response.code(), Toast.LENGTH_LONG).show();
                    });
                } else {
                    runOnUiThread(() -> {
                        textView.setText("Request failed");
                        Toast.makeText(APISender.this, "Request failed with code: " + response.code(), Toast.LENGTH_LONG).show();
                    });
                }
            }
        });
    }

    // Step counting functions from server
    private int countSteps(double[][] accelData, double threshold, int minDistance) {
        double[] magnitudes = calculateMagnitude(accelData);
        int[] peaks = findPeaks(magnitudes, threshold, minDistance);
        return peaks.length;
    }

    private double[] calculateMagnitude(double[][] data) {
        double[] magnitudes = new double[data.length];
        for (int i = 0; i < data.length; i++) {
            magnitudes[i] = Math.sqrt(data[i][0] * data[i][0] + data[i][1] * data[i][1] + data[i][2] * data[i][2]);
        }
        return magnitudes;
    }

    private int[] findPeaks(double[] magnitudes, double threshold, int minDistance) {
        int[] peaks = new int[magnitudes.length];
        int peakCount = 0;
        for (int i = 1; i < magnitudes.length - 1; i++) {
            if (magnitudes[i] > threshold && magnitudes[i] > magnitudes[i - 1] && magnitudes[i] > magnitudes[i + 1]) {
                if (peakCount == 0 || i - peaks[peakCount - 1] >= minDistance) {
                    peaks[peakCount++] = i;
                }
            }
        }
        return java.util.Arrays.copyOf(peaks, peakCount);
    }
}
