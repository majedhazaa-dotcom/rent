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
import clientRequestsRoutes from './routes/clientRequests.js';
import matchingRoutes from './routes/matching.js';
import sourcesRoutes, { dispatchRouter } from './routes/sources.js';
import externalSearchRoutes from './routes/externalSearch.js';
import unifiedReportsRoutes from './routes/unifiedReports.js';
import usersPermissionsRoutes from './routes/usersPermissions.js';
import auditLogsRoutes from './routes/auditLogs.js';
import appointmentsRoutes from './routes/appointments.js';
import govRenewalsRoutes from './routes/govRenewals.js';
import generalSettingsRoutes from './routes/generalSettings.js';
import backupsRoutes from './routes/backups.js';
import dashboardRoutes from './routes/dashboard.js';
import propertyManagementRoutes from './routes/propertyManagement.js';
import accountingRoutes from './routes/accounting.js';
import { ensureMatchTables, syncMatches } from './utils/opportunityEngine.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3001;

// Initialize relational database schema and seed data
initSchema();
seedDatabase();

// المطابقة والفرص العقارية: storage + automatic re-sync (new/approved/edited properties & requests, price, area,
// specs, reactivation and availability changes are all picked up without touching the other sections' code)
ensureMatchTables();
try { syncMatches({ force: true }); } catch (err) { console.error('match sync failed:', err.message); }
setInterval(() => {
  try { syncMatches({ force: true }); } catch (err) { console.error('match sync failed:', err.message); }
}, 60000).unref();

const app = express();
app.use(cors());
app.use(express.json({ limit: '15mb' }));

// Static uploads (media & archived documents)
app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));

// API Routes
app.use('/api/auth', authRoutes);
app.use('/api/properties', propertiesRoutes);
app.use('/api/clients', clientsRoutes);
app.use('/api/client-requests', clientRequestsRoutes);
app.use('/api/matching', matchingRoutes);
app.use('/api/sources', sourcesRoutes);
app.use('/api/dispatch', dispatchRouter);
app.use('/api/external-search', externalSearchRoutes);
app.use('/api/unified-reports', unifiedReportsRoutes);
app.use('/api/users-permissions', usersPermissionsRoutes);
app.use('/api/audit-logs', auditLogsRoutes);
app.use('/api/appointments', appointmentsRoutes);
app.use('/api/gov-renewals', govRenewalsRoutes);
app.use('/api/general-settings', generalSettingsRoutes);
app.use('/api/backups', backupsRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/property-management', propertyManagementRoutes);
app.use('/api/accounting', accountingRoutes);
app.use('/api/offices', officesRoutes);
app.use('/api/deals', dealsRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/shared-offers', sharedOffersRoutes);
app.use('/api/public/offers', publicOfferRouter);

app.get('/api/health', (_, res) => {
  res.json({ status: 'ok', system: 'فيلا لأعمال السمسرة' });
});

app.use((err, _req, res, _next) => {
  res.status(err?.status || 500).json({ error: err?.message || 'حدث خطأ غير متوقع في الخادم' });
});

// Serve built Vite client if present
const distDir = path.resolve(__dirname, '../dist');
app.use(express.static(distDir));

app.listen(PORT, () => {
  console.log(`فيلا لأعمال السمسرة - الخادم يعمل على المنفذ ${PORT}`);
});
