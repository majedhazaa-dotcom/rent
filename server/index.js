import express from 'express';
import cors from 'cors';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { initSchema } from './db/database.js';
import { seedDatabase } from './db/seed.js';
import authRoutes from './routes/auth.js';
import propertiesRoutes from './routes/properties.js';
import clientsRoutes from './routes/clients.js';
import officesRoutes from './routes/offices.js';
import dealsRoutes from './routes/deals.js';
import reportsRoutes from './routes/reports.js';
import sharedOffersRoutes, { publicOfferRouter } from './routes/sharedOffers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3001;

// Initialize relational database schema and seed data
initSchema();
seedDatabase();

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));

// Static uploads (media & archived documents)
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/properties', propertiesRoutes);
app.use('/api/clients', clientsRoutes);
app.use('/api/offices', officesRoutes);
app.use('/api/deals', dealsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/shared-offers', sharedOffersRoutes);
app.use('/api/public/offers', publicOfferRouter);

app.get('/api/health', (_, res) => {
  res.json({ status: 'ok', system: 'فيلا لأعمال السمسرة' });
});

// Serve built Vite client if present
const distDir = path.resolve(__dirname, '../dist');
app.use(express.static(distDir));

app.listen(PORT, () => {
  console.log(`فيلا لأعمال السمسرة - الخادم يعمل على المنفذ ${PORT}`);
});
