#include <WiFiS3.h>
//This

// Configure these values for the board and network before uploading.
char ssid[] = "CenturyLink2246_EXT";
char pass[] = "axsjejfjn4r92b";
const char SERVER_HOST[] = "192.168.0.120";
const uint16_t SERVER_PORT = 3000;
const char SERVER_PATH[] = "/iot-dr";

// Defaults for an Uno R4 WiFi with digital-output sound sensor and button.
const uint8_t SOUND_SENSOR_PIN = 2;
const uint8_t LED_PIN = 13;
const uint8_t BUTTON_PIN = 3;

const unsigned long SAMPLE_INTERVAL_MS = 1000;
const unsigned long BUTTON_DEBOUNCE_MS = 40;
const unsigned long WIFI_RETRY_INTERVAL_MS = 5000;
const unsigned long HTTP_TIMEOUT_MS = 5000;

WiFiClient client;

bool sessionPaused = false;
bool soundDetectedPending = false;
volatile bool soundEventDetected = false;
volatile bool buttonPressEventPending = false;
volatile bool buttonPressHasBeenAccepted = false;
volatile unsigned long lastButtonInterruptAt = 0;
volatile unsigned long buttonPressEventAt = 0;
bool buttonPressedPending = false;
bool pauseDurationPending = false;
String completedPauseDuration;

bool ledIsOn = false;
unsigned long pauseStartedAt = 0;
unsigned long lastSampleAt = 0;
unsigned long lastWiFiAttemptAt = 0;

// Capture brief pulses even while the synchronous HTTP request blocks loop().
void onSoundDetected() {
  soundEventDetected = true;
}

void onButtonPressed() {
  const unsigned long now = millis();
  if (!buttonPressHasBeenAccepted ||
      now - lastButtonInterruptAt >= BUTTON_DEBOUNCE_MS) {
    lastButtonInterruptAt = now;
    buttonPressHasBeenAccepted = true;
    buttonPressEventAt = now;
    buttonPressEventPending = true;
  }
}

String formatDuration(unsigned long durationMs) {
  const unsigned long totalSeconds = durationMs / 1000UL;
  const unsigned long hours = totalSeconds / 3600UL;
  const uint8_t minutes = (totalSeconds % 3600UL) / 60UL;
  const uint8_t seconds = totalSeconds % 60UL;

  String result;
  if (hours < 10) {
    result += '0';
  }
  result += String(hours);
  result += ':';
  if (minutes < 10) {
    result += '0';
  }
  result += String(minutes);
  result += ':';
  if (seconds < 10) {
    result += '0';
  }
  result += String(seconds);
  return result;
}

bool ensureWiFi(unsigned long now) {
  if (WiFi.status() == WL_CONNECTED) {
    return true;
  }

  if (now - lastWiFiAttemptAt >= WIFI_RETRY_INTERVAL_MS) {
    Serial.println("Wi-Fi disconnected; retrying...");
    WiFi.begin(ssid, pass);
    lastWiFiAttemptAt = now;
  }
  return false;
}

void handleButtonPress(unsigned long pressedAt) {
  buttonPressedPending = true;
  Serial.println("Button pressed");
  sessionPaused = !sessionPaused;

  if (sessionPaused) {
    pauseStartedAt = pressedAt;
    Serial.println("Session paused.");
  } else {
    completedPauseDuration = formatDuration(pressedAt - pauseStartedAt);
    pauseDurationPending = true;
    Serial.print("Session resumed after ");
    Serial.println(completedPauseDuration);
  }
}

String makeRequestBody(bool soundDetected, bool buttonPressed) {
  String body = "{\"sound_detected\":";
  body += soundDetected ? "true" : "false";
  body += ",\"button_pressed\":";
  body += buttonPressed ? "true" : "false";
  body += ",\"session_paused\":";
  body += sessionPaused ? "true" : "false";
  body += ",\"pause_duration\":";

  if (pauseDurationPending) {
    body += '\"';
    body += completedPauseDuration;
    body += '\"';
  } else {
    body += "null";
  }

  body += '}';
  return body;
}

bool postReading(const String& body) {
  if (!client.connect(SERVER_HOST, SERVER_PORT)) {
    Serial.println("Could not connect to the server.");
    client.stop();
    return false;
  }

  client.setTimeout(HTTP_TIMEOUT_MS);
  client.print("POST ");
  client.print(SERVER_PATH);
  client.println(" HTTP/1.1");
  client.print("Host: ");
  client.print(SERVER_HOST);
  client.print(':');
  client.println(SERVER_PORT);
  client.println("Content-Type: application/json");
  client.print("Content-Length: ");
  client.println(body.length());
  client.println("Connection: close");
  client.println();
  client.print(body);

  const unsigned long responseStartedAt = millis();
  while (!client.available() && client.connected() &&
         millis() - responseStartedAt < HTTP_TIMEOUT_MS) {
    delay(10);
  }

  bool succeeded = false;
  if (client.available()) {
    const String statusLine = client.readStringUntil('\n');
    Serial.print("Server response: ");
    Serial.println(statusLine);
    succeeded = statusLine.indexOf(" 201 ") >= 0;
  } else {
    Serial.println("Server response timed out.");
  }

  client.stop();
  return succeeded;
}

void setup() {
  Serial.begin(9600);
  pinMode(SOUND_SENSOR_PIN, INPUT);
  pinMode(LED_PIN, OUTPUT);
  pinMode(BUTTON_PIN, INPUT_PULLUP);
  digitalWrite(LED_PIN, LOW);
  attachInterrupt(
    digitalPinToInterrupt(SOUND_SENSOR_PIN),
    onSoundDetected,
    RISING
  );
  attachInterrupt(
    digitalPinToInterrupt(BUTTON_PIN),
    onButtonPressed,
    FALLING
  );

  Serial.println("Connecting to Wi-Fi...");
  WiFi.begin(ssid, pass);
  lastWiFiAttemptAt = millis();

  while (WiFi.status() != WL_CONNECTED) {
    delay(500);
    Serial.print('.');
  }

  Serial.println();
  Serial.print("Connected. Device IP: ");
  Serial.println(WiFi.localIP());
  lastSampleAt = millis();
}

void loop() {
  const unsigned long now = millis();

  noInterrupts();
  const bool soundDetected = soundEventDetected;
  soundEventDetected = false;
  const bool buttonWasPressed = buttonPressEventPending;
  const unsigned long buttonPressedAt = buttonPressEventAt;
  buttonPressEventPending = false;
  interrupts();

  if (buttonWasPressed) {
    handleButtonPress(buttonPressedAt);
  }

  if (soundDetected) {
    soundDetectedPending = true;
    ledIsOn = !ledIsOn;
    digitalWrite(LED_PIN, ledIsOn ? HIGH : LOW);
    Serial.println("Sound detected; toggled LED.");
  }

  if (now - lastSampleAt < SAMPLE_INTERVAL_MS) {
    return;
  }
  lastSampleAt = now;

  if (!ensureWiFi(now)) {
    Serial.println("Reading not sent; waiting for Wi-Fi.");
    return;
  }

  const String body = makeRequestBody(
    soundDetectedPending,
    buttonPressedPending
  );
  Serial.print("Sending: ");
  Serial.println(body);

  if (postReading(body)) {
    soundDetectedPending = false;
    buttonPressedPending = false;
    pauseDurationPending = false;
  }
}