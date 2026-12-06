

-- Table 13: custom_foods (user-created foods, private per user)
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS custom_foods (
    custom_food_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    food_name VARCHAR(255) NOT NULL,
    calories_per_100g DECIMAL(8,2) NOT NULL DEFAULT 0.00,
    protein_per_100g DECIMAL(8,2) NOT NULL DEFAULT 0.00,
    carbs_per_100g DECIMAL(8,2) NOT NULL DEFAULT 0.00,
    fat_per_100g DECIMAL(8,2) NOT NULL DEFAULT 0.00,
    fibre_per_100g DECIMAL(8,2) NOT NULL DEFAULT 0.00,
    serving_size VARCHAR(50) DEFAULT '100g',
    serving_weight_g DECIMAL(8,2) DEFAULT 100.00,
    unit VARCHAR(20) DEFAULT 'grams',
    ingredients_json TEXT,
    is_estimated TINYINT(1) DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    INDEX idx_custom_foods_user (user_id),
    CONSTRAINT fk_custom_foods_user
        FOREIGN KEY (user_id) REFERENCES users(user_id)
        ON DELETE CASCADE
        ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Dated goal snapshots used by historical analytics. Matches schema.sql and
-- backend/src/config/hydrationHistorySchemaMigration.js.
CREATE TABLE IF NOT EXISTS nutrition_goals_history (
    history_id INT AUTO_INCREMENT PRIMARY KEY,
    user_id INT NOT NULL,
    daily_calories DECIMAL(8,2) NOT NULL,
    protein_g DECIMAL(8,2) NOT NULL,
    carbs_g DECIMAL(8,2) NOT NULL,
    fat_g DECIMAL(8,2) NOT NULL,
    water_ml DECIMAL(8,2) NOT NULL,
    bmi DECIMAL(5,2),
    bmr DECIMAL(8,2),
    tdee DECIMAL(8,2),
    effective_from DATE NOT NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_goals_history_user (user_id),
    CONSTRAINT fk_goals_history_user
        FOREIGN KEY (user_id) REFERENCES users(user_id)
        ON DELETE CASCADE
        ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Existing databases receive the non-destructive meal_items and goal-history
-- migrations when the backend connects. Both inspect INFORMATION_SCHEMA before
-- altering tables, so deploying does not require rerunning non-idempotent DDL.

