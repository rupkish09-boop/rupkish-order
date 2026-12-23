# Purchase, Order & Inventory Management System

Full-stack **MERN + TypeScript** web application for managing clothing business Product Master SKUs, wholesaler purchases, marketplace orders, profit calculations, inventory stock movements, Customer/RTO returns, and business reports.

## Tech Stack
- **Database**: MongoDB (`Decimal128` for exact monetary storage) + Mongoose
- **Backend**: Node.js, Express, TypeScript, Zod, `decimal.js`, `xlsx`
- **Frontend**: React 18, TypeScript, Vite, Tailwind CSS v4, Recharts, Lucide Icons

## Prerequisites
- Node.js 20+ (`v24.11.1` verified)
- MongoDB Server running locally on `mongodb://127.0.0.1:27017`

## Setup & Run Locally
```bash
# 1. Install all dependencies (root, server, client)
npm run install:all

# 2. Configure backend environment (already pre-configured in server/.env)
# PORT=5000
# MONGODB_URI=mongodb://127.0.0.1:27017/order_management
# CORS_ORIGIN=http://localhost:5173

# 3. Start both backend (http://localhost:5000) and frontend (http://localhost:5173)
npm run dev
```

## Build & Test
```bash
# Type-check & build both backend and frontend
npm run build

# Run full automated integration test suite (all 18 required scenarios + DB verification)
npm test
```

## Notes on MongoDB Transactions
`server/src/config/db.ts` automatically detects whether MongoDB is running as a replica set or standalone instance:
- On a **Replica Set** / MongoDB Atlas: uses native multi-document ACID transactions (`session.withTransaction`).
- On a **Standalone** local MongoDB instance: uses atomic conditional document updates (`findOneAndUpdate`) and unique `idempotencyKey` guards in `stock_movements` to prevent duplicate stock deductions or return restorations.
