package com.clj.blesample;

import android.app.ProgressDialog;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.appcompat.app.AppCompatActivity;

import com.google.android.gms.tasks.OnCompleteListener;
import com.google.android.gms.tasks.Task;
import com.google.firebase.auth.AuthResult;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.database.DatabaseReference;
import com.google.firebase.database.FirebaseDatabase;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;

public class SignUp extends AppCompatActivity {

    private FirebaseAuth auth;
    private DatabaseReference databaseRef;
    private EditText signupPhone, signupPassword;
    private Button signupButton;
    private TextView loginRedirectText;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_sign_up);

        auth = FirebaseAuth.getInstance();
        databaseRef = FirebaseDatabase.getInstance().getReference("Users");

        signupPhone = findViewById(R.id.signup_phone);
        signupPassword = findViewById(R.id.signup_password);
        signupButton = findViewById(R.id.signup_button);
        loginRedirectText = findViewById(R.id.loginRedirectText);

        // Initialize ProgressDialog
        ProgressDialog progressDialog = new ProgressDialog(this);
        progressDialog.setMessage("Signing up...");
        progressDialog.setCancelable(false);

        signupButton.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                String ogPhone = signupPhone.getText().toString().trim();
                String phone = ogPhone.startsWith("0") ? "+92" + ogPhone.substring(1) : ogPhone;
                String password = signupPassword.getText().toString().trim();

                // Validate phone number
                if (phone.isEmpty()) {
                    signupPhone.setError("Phone number cannot be empty");
                    return;
                }

                if (!android.util.Patterns.PHONE.matcher(phone).matches()) {
                    signupPhone.setError("Enter a valid phone number");
                    return;
                }

                // Validate password
                if (password.isEmpty()) {
                    signupPassword.setError("Password cannot be empty");
                    return;
                }

                if (password.length() < 6) {
                    signupPassword.setError("Password must be at least 6 characters");
                    return;
                }

                progressDialog.show();

                // Register user with Firebase using phone number as email format
                String dummyEmail = phone + "@arkangel.com"; // Use phone number as a dummy email
                auth.createUserWithEmailAndPassword(dummyEmail, password)
                        .addOnCompleteListener(new OnCompleteListener<AuthResult>() {
                            @Override
                            public void onComplete(@NonNull Task<AuthResult> task) {
                                if (task.isSuccessful()) {
                                    // Save phone number to Realtime Database
                                    String userId = auth.getCurrentUser().getUid();
                                    databaseRef.child(userId).child("phone").setValue(phone)
                                            .addOnCompleteListener(new OnCompleteListener<Void>() {
                                                @Override
                                                public void onComplete(@NonNull Task<Void> dbTask) {
                                                    if (dbTask.isSuccessful()) {
                                                        Toast.makeText(SignUp.this, "Registration Successful!", Toast.LENGTH_SHORT).show();

                                                        JSONObject jsonObject = new JSONObject();
                                                        try {
                                                            jsonObject.put("recipient", phone);
                                                            jsonObject.put("template", "api_test");
                                                        } catch (JSONException e) {
                                                            e.printStackTrace();
                                                        }

                                                        new Thread(new Runnable() {
                                                            @Override
                                                            public void run() {
                                                                try {
                                                                    String apiUrl = "https://whatsapp-server-vugv.onrender.com/sendTemplate";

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
                                                                        Log.d("API", "Message sent successfully to " + phone);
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
                                                                        startActivity(new Intent(SignUp.this, MainActivity.class));
                                                                        finish();
                                                                    }
                                                                });
                                                            }
                                                        }).start();

                                                    } else {
                                                        Toast.makeText(SignUp.this, "Database Error: " + dbTask.getException().getMessage(), Toast.LENGTH_SHORT).show();
                                                    }
                                                }
                                            });
                                } else {
                                    Toast.makeText(SignUp.this, "Registration Failed: " + task.getException().getMessage(), Toast.LENGTH_SHORT).show();
                                }
                            }
                        });
            }
        });

        loginRedirectText.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View view) {
                startActivity(new Intent(SignUp.this, Login.class));
            }
        });
    }
}
