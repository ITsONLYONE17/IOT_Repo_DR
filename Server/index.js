import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { query } from './Model/connection.js';
import { sendTextMessage } from './Model/twilio.js';

const app = express();
const port = process.env.PORT || 3000;
const serverDirectory = path.dirname(fileURLToPath(import.meta.url));
const publicDirectory = path.join(serverDirectory, 'Public');

app.use(express.json());
app.use(express.static(publicDirectory));

app.get('/', (request, response) => {
    response.sendFile(path.join(publicDirectory, 'main.html'));
});

app.post('/pa3/', async (request, response) => {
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

app.listen(port, () => {
    console.log(`Server running on port http://localhost:${port}`);
});
