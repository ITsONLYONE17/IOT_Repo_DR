import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from './Model/connection.js';
import { sendTextMessage } from './Model/twilio.js';
import {getAll} from './Model/model.js';

const app = express();
const port = process.env.PORT || 3000;
const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.join(serverDirectory, 'Public');

app.use(express.json());
app.use(express.static(publicDirectory));

app.get('/', (request, response) => {
    response.sendFile(path.join(publicDirectory, 'main.html'));
});

app.get('/iot-dr/sound', async (request, response) => {
    try {
        const readings = await query(
            'SELECT FROM_UNIXTIME(FLOOR(UNIX_TIMESTAMP(`time`) / 300) * 300) AS interval_start, SUM(sound_detected) AS detections FROM IoT_DR GROUP BY FLOOR(UNIX_TIMESTAMP(`time`) / 300) ORDER BY interval_start ASC'
        );
        return response.status(200).json(readings);
    } catch (error) {
        console.error('Failed to fetch sound readings:', error);
        return response.status(500).json({ message: 'Failed to fetch sound readings' });
    }
});

const MYSQL_TIME_MAX_SECONDS = 838 * 3600 + 59 * 60 + 59;

function durationToSeconds(duration) {
    const [hours, minutes, seconds] = duration.split(':').map(Number);
    return hours * 3600 + minutes * 60 + seconds;
}

function formatMySqlTime(totalSeconds) {
    const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, '0');
    const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, '0');
    const seconds = String(totalSeconds % 60).padStart(2, '0');
    return `${hours}:${minutes}:${seconds}`;
}

app.post('/', async (request, response) => {
    const body = request.body;
    const potValue = typeof body === 'number'
        ? body
        : body?.potval ?? body?.potVal ?? body?.pot_val;

    if (typeof potValue !== 'number' || !Number.isFinite(potValue)) {
        return response.status(400).json({ message: 'A numeric pot value is required' });
    }

    let result;
    try {
        result = await query(
            'INSERT INTO pa3 (pot_val) VALUES (?)',
            [potValue]
        );
    } catch (error) {
        console.error('Failed to insert potval:', error);
        return response.status(500).json({ message: 'Failed to save potval' });
    }

    try {
        await sendTextMessage();
        return response.status(201).json({
            message: 'Potval added and SMS notification submitted',
            id: result.insertId,
            smsSent: true
        });
    } catch (error) {
        console.error('Potval saved, but SMS notification failed:', error);
        return response.status(201).json({
            message: 'Potval added, but SMS notification failed',
            id: result.insertId,
            smsSent: false
        });
    }
});

app.post('/iot-dr', async (request, response) => {
    const body = request.body;
    const isBooleanValue = (value) =>
        typeof value === 'boolean' || value === 0 || value === 1;

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return response.status(400).json({ message: 'A JSON object is required' });
    }

    const { sound_detected, button_pressed, session_paused } = body;
    const pauseDuration = body.pause_duration ?? null;

    if (
        !isBooleanValue(sound_detected) ||
        !isBooleanValue(button_pressed) ||
        !isBooleanValue(session_paused)
    ) {
        return response.status(400).json({
            message: 'sound_detected, button_pressed, and session_paused must be booleans'
        });
    }

    if (pauseDuration !== null) {
        const durationMatch = typeof pauseDuration === 'string'
            ? pauseDuration.match(/^(\d{2,3}):[0-5]\d:[0-5]\d$/)
            : null;

        if (!durationMatch || Number(durationMatch[1]) > 838) {
            return response.status(400).json({
                message: 'pause_duration must be null or a valid MySQL TIME value'
            });
        }
    }

    const pauseDurationSeconds = pauseDuration === null
        ? 0
        : durationToSeconds(pauseDuration);

    try {
        const totalRows = await query(
            'SELECT COALESCE(MAX(TIME_TO_SEC(total_pause_seconds)), 0) AS total_seconds FROM IoT_DR'
        );
        const totalPauseSeconds =
            Number(totalRows[0].total_seconds) + pauseDurationSeconds;

        if (totalPauseSeconds > MYSQL_TIME_MAX_SECONDS) {
            return response.status(400).json({
                message: 'total_pause_seconds exceeds the MySQL TIME limit; use a larger-range column type'
            });
        }

        const totalPauseDuration = formatMySqlTime(totalPauseSeconds);
        const result = await query(
            'INSERT INTO IoT_DR (`time`, sound_detected, button_pressed, session_paused, pause_duration, total_pause_seconds) VALUES (CURRENT_TIMESTAMP, ?, ?, ?, ?, ?)',
            [
                sound_detected ? 1 : 0,
                button_pressed ? 1 : 0,
                session_paused ? 1 : 0,
                pauseDuration,
                totalPauseDuration
            ]
        );

        return response.status(201).json({
            message: 'IoT reading saved',
            id: result.insertId
        });
    } catch (error) {
        console.error('Failed to save IoT reading:', error);
        return response.status(500).json({ message: 'Failed to save IoT reading' });
    }
});

app.listen(port, () => {
    console.log(`Server running on port http://localhost:${port}`);
});
