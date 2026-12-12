import dotenv from 'dotenv';
import twilio from "twilio";

dotenv.config({ path: new URL('.env', import.meta.url) });

const client = twilio(
    process.env.TWILIO_ACCOUNT_SID,
    process.env.TWILIO_AUTH_TOKEN
);

async function sendTextMessage() {
    const message = await client.messages.create({
        body: "sms_internal_alerts",
        from: process.env.TWILIO_PHONE_NUMBER,
        to: process.env.MY_PHONE_NUMBER
    });

    console.log("SMS submitted:", message.sid);
}

export {sendTextMessage};
