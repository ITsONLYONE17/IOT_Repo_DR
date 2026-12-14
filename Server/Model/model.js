import { query } from "./connection.js";

async function getAll() {
    return await query('SELECT * FROM IoT_DR');
}

export { getAll };