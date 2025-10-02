package com.clj.blesample;

import android.content.Intent;
import android.os.AsyncTask;
import android.os.Bundle;
import android.util.Log;
import android.widget.Button;
import android.widget.EditText;
import android.widget.Toast;
import android.app.ProgressDialog;

import org.json.JSONException;
import org.json.JSONObject;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;

import com.google.android.gms.tasks.OnCompleteListener;
import com.google.android.gms.tasks.Task;
import com.google.firebase.auth.AuthResult;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.database.DatabaseReference;
import com.google.firebase.database.FirebaseDatabase;

public class signup_metadat extends AppCompatActivity {
    private EditText ageEditText;
    private EditText heightEditText;
    private EditText weightEditText;
    private EditText hearthistoryeditText;
    private EditText bloodPressureEditText;
    private EditText bloodSugarEditText;
    private EditText phoneNumberEditText;
    private Button signupButton;

    private FirebaseAuth mAuth;
    private DatabaseReference mDatabase;
    private ProgressDialog progressDialog;  // Declare ProgressDialog

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_signup_metadat);

        // Initialize Firebase Auth
        mAuth = FirebaseAuth.getInstance();
        // Initialize Firebase Database
        mDatabase = FirebaseDatabase.getInstance().getReference();

        // Initialize views
        ageEditText = findViewById(R.id.signup_age);
        heightEditText = findViewById(R.id.signup_height);
        signupButton = findViewById(R.id.signup_button);
        hearthistoryeditText = findViewById(R.id.signup_hearthistory);
        bloodPressureEditText=findViewById(R.id.signup_bloodpressure);
        bloodSugarEditText=findViewById(R.id.signup_bloodsugar);
        phoneNumberEditText=findViewById(R.id.signup_phone);
        weightEditText = findViewById(R.id.signup_weight);

        // Initialize ProgressDialog
        progressDialog = new ProgressDialog(this);
        progressDialog.setMessage("Signing up...");
        progressDialog.setCancelable(false);

        // Get email and password from intent extras
        String email = getIntent().getStringExtra("email");
        String password = getIntent().getStringExtra("password");

        // Set click listener for signup button
        signupButton.setOnClickListener(v -> {
            String age = ageEditText.getText().toString().trim();
            String height = heightEditText.getText().toString().trim();
            String weight = weightEditText.getText().toString().trim();
            String hearthistory = hearthistoryeditText.getText().toString().trim();
            String bloodPressure = bloodPressureEditText.getText().toString().trim();
            String bloodSugar = bloodSugarEditText.getText().toString().trim();
            String phoneNumber = phoneNumberEditText.getText().toString().trim();

            // Validate age and height (you can add more validation as needed)
            if (age.isEmpty()) {
                ageEditText.setError("Age is required");
                ageEditText.requestFocus();
                return;
            }

            if (height.isEmpty()) {
                heightEditText.setError("Height is required");
                heightEditText.requestFocus();
                return;
            }
            if (weight.isEmpty()) {
                weightEditText.setError("Weight is required");
                weightEditText.requestFocus();
                return;
            }
            if (hearthistory.isEmpty()) {
                hearthistoryeditText.setError("Heart History is required");
                hearthistoryeditText.requestFocus();
                return;
            }
            if (bloodPressure.isEmpty()) {
                bloodPressureEditText.setError("Blood Pressure is required");
                bloodPressureEditText.requestFocus();
                return;
            }
            if (bloodSugar.isEmpty()) {
                bloodSugarEditText.setError("Blood Sugar is required");
                bloodSugarEditText.requestFocus();
                return;
            }
            if (phoneNumber.isEmpty()) {
                phoneNumberEditText.setError("Phone Number is required");
                phoneNumberEditText.requestFocus();
                return;
            }

            if (phoneNumber.startsWith("0")) {
                phoneNumber = "+92" + phoneNumber.substring(1);
                phoneNumberEditText.setText(phoneNumber); // Update the EditText with the new format
            }

            // Show the ProgressDialog when sign-up process starts
            progressDialog.show();

            // Perform signup with Firebase using email and password
            String finalPhoneNumber = phoneNumber;

            mAuth.createUserWithEmailAndPassword(email, password)
                    .addOnCompleteListener(signup_metadat.this, new OnCompleteListener<AuthResult>() {
                        @Override
                        public void onComplete(@NonNull Task<AuthResult> task) {
                            if (task.isSuccessful()) {
                                // Sign up success, update UI with the signed-in user's information
                                Log.d("TAG", "createUserWithEmail:success");
                                Toast.makeText(signup_metadat.this, "Sign up successful.", Toast.LENGTH_SHORT).show();

                                // Get the user ID
                                String userId = mAuth.getCurrentUser().getUid();


                                // Create a user object
                                User user = new User(email, age, height, weight, hearthistory,bloodPressure,bloodSugar, finalPhoneNumber);

                                // Write the user to the database
                                mDatabase.child("users").child(userId).setValue(user)
                                        .addOnCompleteListener(new OnCompleteListener<Void>() {
                                            @Override
                                            public void onComplete(@NonNull Task<Void> task) {
                                                if (task.isSuccessful()) {
                                                    String phoneNumber = user.phoneNumber; // Get the user's phone number

                                                    JSONObject jsonObject = new JSONObject();
                                                    try {
                                                        jsonObject.put("recipient", phoneNumber);
                                                        jsonObject.put("template", "api_test");
                                                    } catch (JSONException e) {
                                                        e.printStackTrace();
                                                    }

                                                    new Thread(new Runnable() {
                                                        @Override
                                                        public void run() {
                                                            try {
                                                                String apiUrl = "https://whatsapp-server-phi.vercel.app/sendTemplate";

                                                                // Set up the connection to the API
                                                                URL url = new URL(apiUrl);
                                                                HttpURLConnection urlConnection = (HttpURLConnection) url.openConnection();
                                                                urlConnection.setRequestMethod("POST");
                                                                urlConnection.setDoOutput(true);
                                                                urlConnection.setRequestProperty("Content-Type", "application/json");

                                                                // Write the JSON payload to the request body
                                                                OutputStream os = urlConnection.getOutputStream();
                                                                os.write(jsonObject.toString().getBytes("UTF-8"));
                                                                os.close();

                                                                // Get the response code
                                                                int responseCode = urlConnection.getResponseCode();
                                                                if (responseCode == HttpURLConnection.HTTP_OK) {
                                                                    // Successfully sent the request
                                                                    Log.d("API", "Message sent successfully to " + phoneNumber);
                                                                } else {
                                                                    // Handle error response
                                                                    Log.e("API", "Error: " + responseCode);
                                                                }

                                                                // Close the connection
                                                                urlConnection.disconnect();

                                                            } catch (Exception e) {
                                                                e.printStackTrace();
                                                                Log.e("API", "Error: " + e.getMessage());
                                                            }

                                                            // Update the UI after completing the network request (run on the main thread)
                                                            runOnUiThread(new Runnable() {
                                                                @Override
                                                                public void run() {
                                                                    progressDialog.dismiss();
                                                                    // Data saved successfully, navigate to MainActivity
                                                                    startActivity(new Intent(signup_metadat.this, MainActivity.class));
                                                                    finish();
                                                                }
                                                            });
                                                        }
                                                    }).start();

                                                } else {
                                                    // Dismiss ProgressDialog once processed
                                                    progressDialog.dismiss();
                                                    // Failed to save data
                                                    Toast.makeText(signup_metadat.this, "Failed to save user data. " + task.getException().getMessage(),
                                                            Toast.LENGTH_SHORT).show();
                                                }
                                            }
                                        });
                            } else {
                                // Dismiss ProgressDialog if failed
                                progressDialog.dismiss();

                                // If sign up fails, display a message to the user.
                                Log.w("TAG", "createUserWithEmail:failure", task.getException());
                                Toast.makeText(signup_metadat.this, "Sign up failed. " + task.getException().getMessage(),
                                        Toast.LENGTH_SHORT).show();

                                startActivity(new Intent(signup_metadat.this, SignUp.class));
                                finish();
                            }
                        }
                    });
        });
    }


    public static class User {
        public String email, age, height, weight, heartHistory, bloodPressure, bloodSugar, phoneNumber;

        public User() {
            // Default constructor required for calls to DataSnapshot.getValue(User.class)
        }

        public User(String email, String age, String height, String weight, String heartHistory, String bloodPressure, String bloodSugar, String phoneNumber) {
            this.email = email;
            this.age = age;
            this.height = height;
            this.weight = weight;
            this.heartHistory = heartHistory;
            this.bloodPressure = bloodPressure;
            this.bloodSugar = bloodSugar;
            this.phoneNumber = phoneNumber;
        }
    }
}