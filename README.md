# FitMaster AI – Intelligent Nutrition Tracker
> **Academic Capstone Project in Computer Science and Engineering**

[![Node.js](https://img.shields.io/badge/Node.js-v20+-green.svg)](https://nodejs.org)
[![Express](https://img.shields.io/badge/Express.js-v4.19-lightgrey.svg)](https://expressjs.com)
[![MySQL](https://img.shields.io/badge/MySQL-8.0+-blue.svg)](https://www.mysql.com)
[![Python](https://img.shields.io/badge/Python-3.10+-yellow.svg)](https://www.python.org)
[![FastAPI](https://img.shields.io/badge/FastAPI-v0.110+-teal.svg)](https://fastapi.tiangolo.com)
[![TensorFlow](https://img.shields.io/badge/TensorFlow-2.15+-orange.svg)](https://www.tensorflow.org)
[![Scikit--Learn](https://img.shields.io/badge/Scikit--Learn-1.4+-blueviolet.svg)](https://scikit-learn.org)
[![Matplotlib](https://img.shields.io/badge/Matplotlib-Visualization-red.svg)](https://matplotlib.org)

---

## 1. Project Introduction
**FitMaster AI** is an intelligent, full-stack nutrition and hydration management system engineered to provide personalized dietary guidance, real-time metabolic target calculation, manual meal logging with dynamic scaling, server-side Matplotlib data analytics, and machine learning-powered food recommendation.

Built with an academic focus on architectural modularity, mathematical rigor, clean separation of concerns, and data integrity, FitMaster AI strictly uses verified nutritional datasets normalized to per-100g standards and enforces strict security best practices (JWT authentication, bcrypt password hashing, and parameterized SQL queries).

---

## 2. Key Modules & Features
1. **User Authentication & Authorization**: Secure registration, login, logout, password hashing with bcrypt, JWT authorization header validation.
2. **Interactive User Profile Management**: Age, gender, height (cm), weight (kg), physical activity tier, and fitness goals with dual interactive sliders, real-time Mifflin-St Jeor calculations, and live BMI gauge.
3. **Metabolic Nutrition Calculator**: Scientific BMI, BMR, TDEE, and personalized calorie/macro targets with explicit health disclaimers.
4. **Interactive Food & Nutrition Tracker**: Instant substring search across verified databanks, live serving size adjustment in grams ($g$), dynamic calorie/macro meters, and meal slot allocation (Breakfast, Lunch, Dinner, Snacks).
5. **Interactive Hydration Tracker**: Fluid intake monitoring with animated circular wave gauge, interactive goal adjustments, quick-add volumes (ml), and intake history ledger.
6. **Interactive Progress Analytics**: Responsive Chart.js client-side visualizations for daily/weekly macronutrients, bodyweight trajectory tracking with weigh-in log, and hydration consistency.
7. **AI Nutrition Assistant**: Authenticated Google Gemini chat for nutrition and fitness questions, personalized from the signed-in user's saved profile and nutrition targets. Configure `GEMINI_API_KEY` in the backend environment; the browser never receives the key.

---

## 3. Technology Stack
- **Frontend**: HTML5, Vanilla CSS3 (Custom Design System, Glassmorphic Navy Theme), Vanilla JavaScript (ES6+), Chart.js, Fetch API.
- **Primary Backend**: Node.js, Express.js, JWT, bcryptjs, mysql2/promise, express-validator, dotenv.
- **Database**: MySQL 8.0+, 3NF Relational Schema, Foreign Keys, Indexes.
- **AI Microservice**: Python, FastAPI, Scikit-learn, TensorFlow/Keras, Pandas, NumPy.
- **Visualization**: Interactive Client-side Chart.js Engine.

---

## 4. Project Directory Structure
```
FitMaster-AI/
├── frontend/               # Vanilla HTML5, CSS3, JavaScript interface
│   ├── css/                # Custom CSS design system and module styles
│   ├── js/                 # API client, auth controller, module controllers
│   ├── assets/             # Images and SVG icons
│   └── *.html              # Standalone module views (dashboard, tracker, etc.)
├── backend/                # Primary Node.js/Express REST API server
│   ├── src/
│   │   ├── config/         # Database connection pool and env configuration
│   │   ├── controllers/    # Request handlers for auth, profile, foods, meals
│   │   ├── middleware/     # JWT authentication, error handling
│   │   ├── routes/         # Express API route declarations
│   │   ├── services/       # Core business logic and Python AI integration
│   │   └── validators/     # Express-validator validation chains
├── ai-service/             # Python FastAPI microservice
│   ├── app/                # Endpoints, gap analysis, recommendation logic
│   ├── app/analytics/      # Server-side Matplotlib chart generators
│   ├── cv_research/        # Standalone OpenCV research scripts
│   ├── training/           # ML/DL training and evaluation scripts
│   ├── saved_models/       # Serialized models (.pkl, .keras)
│   └── generated_charts/   # Dynamic PNG charts
├── dataset/                # Dataset ingestion and preprocessing pipeline
│   ├── raw/                # Untouched raw dataset files
│   ├── processed/          # Standardized per-100g nutritional CSVs
│   └── scripts/            # Python preprocessor and MySQL import scripts
├── database/               # Relational database artifacts
│   ├── schema.sql          # 3NF DDL schema with constraints and indexes
│   └── seed.sql            # Nutritional food seed and sample records
├── docs/                   # Detailed academic architecture and design docs
└── tests/                  # Automated unit and integration test suites
```

---

## 5. Development Phases & Current Status
- [x] **Phase 1: Workspace Inspection & Directory Structure Setup** (Completed)
- [x] **Phase 2: MySQL Schema Design & Dual-Mode Database Connection** (Completed)
- [x] **Phase 3: Node.js & Express REST Backend Implementation** (Completed)
- [x] **Phase 4: Authentication & User Profile Services** (Completed)
- [x] **Phase 5: Nutritional Dataset Preprocessing & Ingestion** (Completed - 95 verified foods)
- [x] **Phase 6: Food Tracker & Meal Planner Modules** (Completed)
- [x] **Phase 7: Nutrition Calculator & Hydration Tracker** (Completed)
- [x] **Phase 8: Python AI Microservice (FastAPI)** (Completed)
- [x] **Phase 9: ML / DL Training & Evaluation Pipeline** (Completed - RF & DNN Models Serialized)
- [x] **Phase 10: Server-Side Matplotlib Data Analytics** (Completed - 7 Publication-Grade Visualizations)
- [x] **Phase 11: Frontend UI/UX Design & Implementation** (Completed - 9 Glassmorphic Navy Views)
- [x] **Phase 12: End-to-End System Integration** (Completed)
- [x] **Phase 13: Full Integration Testing & Documentation Finalization** (Completed - 16 Node tests & 4 AI test suites passed)

---

## 6. Getting Started & Running the Application

### Prerequisites
- Node.js (v18 or higher)
- Python (v3.10 or higher) with `pip`

### Step 1: Start the Python AI Microservice
```bash
cd ai-service
source ../.venv/bin/activate  # or activate your python virtualenv
uvicorn app.main:app --host 0.0.0.0 --port 8000
```
*Health Check*: `http://localhost:8000/health`  
*Interactive Docs*: `http://localhost:8000/docs`

### Step 2: Start the Primary Node.js Backend Gateway
In a second terminal window:
```bash
cd backend
npm start
# or npm run dev for auto-reload
```
*Port*: `http://localhost:5000` (Backend automatically serves the frontend static client at root `/`)

### Environment and Render deployment
Copy `.env.example` to `.env` for local development and use a unique, long `JWT_SECRET`. In production, set `NODE_ENV=production`, `JWT_SECRET` (at least 32 random characters), and MySQL `DB_HOST`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` in the backend service; the server now refuses to start if configuration is missing, the persistent database connection fails, or the database would fall back to an ephemeral SQLite file. Changing the JWT secret invalidates existing login tokens.

The frontend calls the same-origin `/api` path because Express serves both the API and frontend. If a separate frontend origin is used, set `CLIENT_URL` to its exact origin (or a comma-separated allowlist). For Render, configure `AI_SERVICE_URL` to the deployed Python service URL (prefer its private service URL), and set the same high-entropy `AI_SERVICE_API_KEY` on both the Node backend and Python service. Set `NODE_ENV=production` on the Python service so its prediction and analytics endpoints require that key. Keep `GEMINI_API_KEY` and all other provider credentials only in the backend environment.

---

## 7. Authentication
The application opens on a public landing page with separate sign-in and account creation options. Registration accepts only Gmail addresses and requires an 8–64 character password with uppercase and lowercase letters, a number, a special character, and no spaces. Existing sessions are checked against the backend before private pages are displayed.

The backend uses TiDB Cloud/MySQL when configured. SQLite is only a non-production development/test fallback; production startup fails if the MySQL connection cannot be established. New local databases do not create demo users or credentials.

---

## 8. Machine Learning Model Performance

| Metric | Random Forest Classifier | Deep Neural Network (MLP) |
| :--- | :--- | :--- |
| **Architecture** | 100 Estimators, max_depth=12 | 4-layer Dense (128-64-32-Output) + Dropout |
| **Accuracy** | **97.00%** | **95.83%** |
| **Precision (Weighted)** | **0.9698** | **0.9412** |
| **Recall / F1-Score** | **0.9686 (F1)** | **0.9407 (Macro F1)** |
| **Artifacts** | `rf_nutrition_classifier.pkl` | `keras_nutrition_model.keras` |

Training convergence curves are generated from saved training history and served through the authenticated Node API. Confusion-matrix charts are not exposed because per-sample prediction data is not persisted.

---

## 9. Academic Integrity & Architectural Constraints
- **Strict Per-100g Standardization**: All nutritional calculations adhere to standard biochemical formulas: $\text{Nutrient Intake} = \frac{\text{Grams Consumed}}{100} \times \text{Nutrient Value per 100g}$.
- **Isolated Research Module**: In compliance with academic guidelines, OpenCV is used strictly for an isolated edge detection and image segmentation benchmarking research paper module (`ai-service/cv_research/`), with **no** camera-based food recognition scanner in the core application.
- **Development Persistence**: The backend can use an embedded SQLite database for non-production development/testing. Production uses the configured MySQL-compatible database (including TiDB Cloud) and never falls back to SQLite.
