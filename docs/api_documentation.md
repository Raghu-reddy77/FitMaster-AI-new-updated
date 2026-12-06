# REST API Documentation - FitMaster AI

All endpoints accept and return `application/json` unless otherwise specified. Chart image endpoints return `image/png`.
Authenticated routes require the header:
`Authorization: Bearer <jwt_token>`

The frontend uses the same-origin `/api` base path. The backend applies `CLIENT_URL` as an exact comma-separated CORS allowlist for separate frontend origins. User-owned records are scoped to the authenticated JWT subject; request-supplied user IDs are not used to select account data.

## Health
| Method | Endpoint | Description | Protected |
|---|---|---|---|
| `GET` | `/api/health` | Backend health check | No |

## 1. Authentication Endpoints (`/api/auth`)
| Method | Endpoint | Description | Protected |
|---|---|---|---|
| `POST` | `/api/auth/register` | Register a new user (`name`, Gmail `email`, strong `password`, matching `confirmPassword`) | No |
| `POST` | `/api/auth/login` | Authenticate user & receive JWT token | No |
| `GET` | `/api/auth/session` | Validate the current JWT and return its public user identity | Yes |
| `POST` | `/api/auth/logout` | Acknowledge logout; the stateless JWT is cleared by the client and remains valid until expiry | Yes |

## 2. User Profile (`/api/users`)
| Method | Endpoint | Description | Protected |
|---|---|---|---|
| `GET` | `/api/users/profile` | Retrieve the authenticated user's profile | Yes |
| `PUT` | `/api/users/profile` | Create or update profile attributes (age, gender, height, weight, activity, goal) | Yes |

## 3. Nutrition & Goal Calculator (`/api/nutrition`)
| Method | Endpoint | Description | Protected |
|---|---|---|---|
| `GET` | `/api/nutrition/goals` | Retrieve saved nutrition targets (Calories, Macros, BMI, BMR, TDEE) | Yes |
| `POST` | `/api/nutrition/calculate` | Compute and store goals based on current profile metrics | Yes |

## 4. Foods Reference (`/api/foods`)
| Method | Endpoint | Description | Protected |
|---|---|---|---|
| `GET` | `/api/foods` | Paginated listing of foods from the database | Yes |
| `GET` | `/api/foods/search` | Search foods by substring name and/or category (`?q=...&category=...`) | Yes |
| `GET` | `/api/foods/categories` | List food categories | Yes |
| `GET` | `/api/foods/:id` | Fetch specific food details and per-100g nutritional profile | Yes |

The current food search UI uses its bundled `BUILTIN_FOODS` list rather than `/api/foods` or `/api/foods/search`. Those backend reference-data routes remain available but are not currently called by the frontend.

### Custom foods (`/api/foods/custom`)
| Method | Endpoint | Description | Protected |
|---|---|---|---|
| `GET` | `/api/foods/custom` | List the authenticated user's custom foods | Yes |
| `POST` | `/api/foods/custom` | Save a custom food | Yes |
| `PUT` | `/api/foods/custom/:id` | Update a custom food owned by the authenticated user | Yes |
| `DELETE` | `/api/foods/custom/:id` | Delete a custom food owned by the authenticated user | Yes |
| `POST` | `/api/foods/custom/estimate` | Estimate nutrition for a custom food using the configured AI service | Yes |

The frontend currently lists, creates, estimates, and deletes custom foods; the update route is available but not used by the current UI.

## 5. Meals Logging (`/api/meals`)
| Method | Endpoint | Description | Protected |
|---|---|---|---|
| `GET` | `/api/meals` | Retrieve logged meals for a specific date (`?date=YYYY-MM-DD`) | Yes |
| `POST` | `/api/meals` | Log a meal (date, meal_type, items array with `food_id` and `quantity_grams`) | Yes |
| `DELETE` | `/api/meals/:id` | Delete a logged meal and its associated items | Yes |

## 6. Hydration Tracker (`/api/water`)
| Method | Endpoint | Description | Protected |
|---|---|---|---|
| `GET` | `/api/water` | Fetch hydration status for a given date (`?date=YYYY-MM-DD`) | Yes |
| `PUT` | `/api/water/goal` | Update the authenticated user's daily water target (`target_ml`) | Yes |
| `POST` | `/api/water` | Add water intake entry (in milliliters) | Yes |
| `DELETE` | `/api/water/:id` | Delete a specific water intake log entry | Yes |

Changing the water goal does not delete intake records. The tracker and dashboard read the saved profile target; the remaining amount is clamped at zero and the percentage at 100%.

## 7. Progress & Weight Tracking (`/api/progress`)
| Method | Endpoint | Description | Protected |
|---|---|---|---|
| `GET` | `/api/progress/daily` | Daily summary of calories, macros, and hydration vs target | Yes |
| `GET` | `/api/progress/weekly` | Aggregated 7-day intake history | Yes |
| `GET` | `/api/progress/monthly`| Aggregated 30-day nutrition trends | Yes |
| `GET` | `/api/progress/weight` | Retrieve the authenticated user's weight history | Yes |
| `POST` | `/api/progress/weight` | Log a new weight measurement (`weight_kg`, `recorded_date`) | Yes |
| `DELETE` | `/api/progress/weight/:id` | Delete a weight measurement owned by the authenticated user | Yes |

## 8. AI Recommendations (`/api/ai`)
| Method | Endpoint | Description | Protected |
|---|---|---|---|
| `POST` | `/api/ai/chat` | Generate a Gemini nutrition and fitness response using the authenticated user's saved profile and goals | Yes |
| `POST` | `/api/ai/recommendations` | Trigger AI gap analysis and generate ranked food suggestions | Yes |
| `GET` | `/api/ai/recommendations/history` | Retrieve historical AI recommendations for the user | Yes |

### Gemini chat request and configuration
`POST /api/ai/chat` accepts `{ "message": "...", "history": [{ "role": "user" | "assistant", "content": "..." }] }`. The message is required and limited to 1,200 characters; history is optional and bounded to 8 entries. Successful responses return `data.reply`, `data.model`, and `data.generated_at`. Requests require a JWT bearer token. The user ID, profile, and saved nutrition targets are loaded server-side from the authenticated account; client-supplied identity or profile fields are ignored.

The backend calls Google's official `@google/genai` SDK with `gemini-3.8-flash` by default. Set `GEMINI_API_KEY` in `backend/.env` for local development or in the backend hosting environment; optionally configure `GEMINI_MODEL` and `GEMINI_TIMEOUT_MS`. Startup logs the selected model and whether a key is configured, without logging its value. Provider failures produce structured logs with a sanitized SDK message, HTTP/API error codes, and category; the key stays server-side and is never placed in frontend code or browser storage. The endpoint allows only nutrition and fitness-related questions, enforces per-user request limits, and does not provide simulated answers if Gemini is unavailable.

## 9. Analytics & Matplotlib Visualizations (`/api/analytics`)
| Method | Endpoint | Description | Protected |
|---|---|---|---|
| `GET` | `/api/analytics/daily` | Generate / retrieve daily breakdown chart PNG | Yes |
| `GET` | `/api/analytics/weekly` | Generate / retrieve 7-day trend chart PNG | Yes |
| `GET` | `/api/analytics/monthly` | Generate / retrieve monthly trend chart PNG | Yes |
| `GET` | `/api/analytics/weight` | Generate / retrieve weight trajectory chart PNG | Yes |
| `GET` | `/api/analytics/nutrition-charts` | Fetch all available chart metadata & URLs for active user | Yes |
| `GET` | `/api/analytics/model-performance` | Fetch available model loss and accuracy charts/metrics from saved training history | Yes |
| `GET` | `/api/analytics/static/:filename` | Fetch a generated chart image through the authenticated Node proxy | Yes |

The Node backend proxies chart images from the AI service; it does not rely on the two Render services sharing a filesystem. AI analytics errors and timeouts are returned as API failures rather than fabricated successful chart data. Confusion-matrix output is not available because the saved model history does not contain per-sample predictions.

## Frontend route coverage
The frontend currently calls auth register/login/logout; user profile GET/PUT; daily progress; meals GET/POST/DELETE; water GET/POST/DELETE and water-goal PUT; custom-food GET/POST/DELETE/estimate; weight GET/POST/DELETE; and AI chat. Backend routes for food reference search/list/categories/detail, nutrition-goal GET/calculate, custom-food PUT, AI recommendations/history, and analytics charts are not called by the current frontend pages. These routes remain independently available; their existence does not imply a frontend integration.

## Configuration and errors
For production, the Node service requires `NODE_ENV=production`, a stable `JWT_SECRET` of at least 32 random characters, and MySQL `DB_HOST`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME`. It will not start with missing database/JWT configuration or fall back to ephemeral SQLite when MySQL is unavailable. Set `AI_SERVICE_URL` and the same high-entropy `AI_SERVICE_API_KEY` on the Node and Python services; the key is sent only in server-to-server requests. Set `CLIENT_URL` only when allowing a separate frontend origin. Validation errors use HTTP 422, unauthenticated requests use 401, and upstream AI failures are surfaced as errors. Local fallback writes are restricted to network failures and are not treated as server-side persistence.
