import { openDb } from './db.js';
import { createApp } from './app.js';

const port = Number(process.env.PORT ?? 4000);
const host = process.env.HOST ?? '0.0.0.0';
const db = openDb();

createApp(db).listen(port, host, () => {
  console.log(`MoneyMap API listening on http://${host === '0.0.0.0' ? 'localhost' : host}:${port}`);
});
