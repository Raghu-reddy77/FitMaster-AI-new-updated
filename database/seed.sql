-- =============================================================================
-- FITMASTER AI – SEED DATA SCRIPT
-- Verified Nutritional Reference Foods & Initial Test User Data
-- Sources: USDA FoodData Central & Indian Nutrient Databank (Anuvaad)
-- All nutrient measurements are strictly per 100 grams
-- =============================================================================

USE fitmaster_ai;

-- Disable foreign key checks for clean seed execution
SET FOREIGN_KEY_CHECKS = 0;
TRUNCATE TABLE ai_recommendations;
TRUNCATE TABLE meal_plan_items;
TRUNCATE TABLE meal_plans;
TRUNCATE TABLE weight_history;
TRUNCATE TABLE water_intake;
TRUNCATE TABLE meal_items;
TRUNCATE TABLE meals;
TRUNCATE TABLE foods;
TRUNCATE TABLE nutrition_goals;
TRUNCATE TABLE user_profiles;
TRUNCATE TABLE users;
SET FOREIGN_KEY_CHECKS = 1;

-- -----------------------------------------------------------------------------
-- 1. Insert Verified Real Nutritional Foods (per 100g)
-- -----------------------------------------------------------------------------
INSERT INTO foods (food_name, category, calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fibre_per_100g, serving_size, source) VALUES
-- Grains & Cereals
('Brown Rice (Cooked)', 'Grains & Cereals', 123.00, 2.74, 25.58, 0.97, 1.60, '1 cup (195g)', 'USDA FoodData Central'),
('White Basmati Rice (Cooked)', 'Grains & Cereals', 130.00, 2.70, 28.20, 0.30, 0.40, '1 cup (158g)', 'Indian Nutrient Databank'),
('Rolled Oats (Raw)', 'Grains & Cereals', 379.00, 13.15, 67.70, 6.52, 10.10, '1/2 cup (40g)', 'USDA FoodData Central'),
('Whole Wheat Roti / Chapati', 'Grains & Cereals', 297.00, 9.80, 52.30, 4.20, 9.60, '1 piece (40g)', 'Indian Nutrient Databank'),
('Quinoa (Cooked)', 'Grains & Cereals', 120.00, 4.40, 21.30, 1.92, 2.80, '1 cup (185g)', 'USDA FoodData Central'),
('Whole Wheat Bread', 'Grains & Cereals', 247.00, 12.96, 41.27, 3.42, 6.00, '1 slice (32g)', 'USDA FoodData Central'),

-- Pulses, Dal & Legumes
('Yellow Lentil Dal (Cooked)', 'Legumes & Pulses', 116.00, 9.02, 20.13, 0.38, 7.90, '1 cup (198g)', 'Indian Nutrient Databank'),
('Chickpeas / Chana (Cooked)', 'Legumes & Pulses', 164.00, 8.86, 27.42, 2.59, 7.60, '1 cup (164g)', 'Indian Nutrient Databank'),
('Kidney Beans / Rajma (Cooked)', 'Legumes & Pulses', 127.00, 8.67, 22.80, 0.50, 6.40, '1 cup (177g)', 'Indian Nutrient Databank'),
('Moong Dal (Cooked)', 'Legumes & Pulses', 105.00, 7.02, 19.15, 0.38, 7.60, '1 cup (202g)', 'Indian Nutrient Databank'),
('Black Beans (Cooked)', 'Legumes & Pulses', 132.00, 8.86, 23.71, 0.54, 8.70, '1 cup (172g)', 'USDA FoodData Central'),
('Soybeans (Boiled)', 'Legumes & Pulses', 172.00, 18.20, 8.40, 8.90, 6.00, '1 cup (172g)', 'USDA FoodData Central'),

-- Dairy & Plant Alternatives
('Paneer (Indian Cottage Cheese)', 'Dairy & Alternatives', 296.00, 18.30, 3.40, 22.80, 0.00, '50g slice', 'Indian Nutrient Databank'),
('Low-Fat Paneer', 'Dairy & Alternatives', 173.00, 25.00, 4.50, 5.50, 0.00, '50g slice', 'Indian Nutrient Databank'),
('Greek Yogurt (Plain, Non-fat)', 'Dairy & Alternatives', 59.00, 10.19, 3.60, 0.39, 0.00, '1 container (170g)', 'USDA FoodData Central'),
('Curd / Dahi (Whole Milk)', 'Dairy & Alternatives', 98.00, 3.50, 4.70, 4.30, 0.00, '1 cup (200g)', 'Indian Nutrient Databank'),
('Skimmed Milk', 'Dairy & Alternatives', 35.00, 3.40, 5.00, 0.10, 0.00, '1 cup (245ml)', 'USDA FoodData Central'),
('Tofu (Firm)', 'Dairy & Alternatives', 76.00, 8.08, 1.87, 4.78, 0.30, '100g slice', 'USDA FoodData Central'),

-- Poultry, Eggs, Meat & Fish
('Chicken Breast (Skinless, Grilled)', 'Poultry & Meat', 165.00, 31.02, 0.00, 3.57, 0.00, '1 breast (172g)', 'USDA FoodData Central'),
('Chicken Thigh (Skinless, Cooked)', 'Poultry & Meat', 209.00, 25.97, 0.00, 10.88, 0.00, '1 thigh (86g)', 'USDA FoodData Central'),
('Whole Egg (Hard Boiled)', 'Poultry & Meat', 155.00, 12.58, 1.12, 10.61, 0.00, '1 large (50g)', 'USDA FoodData Central'),
('Egg White (Boiled)', 'Poultry & Meat', 52.00, 10.90, 0.73, 0.17, 0.00, '1 large (33g)', 'USDA FoodData Central'),
('Atlantic Salmon (Baked)', 'Fish & Seafood', 206.00, 22.10, 0.00, 12.35, 0.00, '1 fillet (154g)', 'USDA FoodData Central'),
('Tilapia (Cooked, Dry Heat)', 'Fish & Seafood', 128.00, 26.15, 0.00, 2.65, 0.00, '1 fillet (116g)', 'USDA FoodData Central'),

-- Vegetables & Greens
('Spinach (Palak, Raw)', 'Vegetables', 23.00, 2.86, 3.63, 0.39, 2.20, '1 cup (30g)', 'Indian Nutrient Databank'),
('Broccoli (Steamed)', 'Vegetables', 35.00, 2.38, 7.18, 0.41, 3.30, '1 cup (156g)', 'USDA FoodData Central'),
('Cauliflower (Gobi, Cooked)', 'Vegetables', 23.00, 1.84, 4.11, 0.45, 2.30, '1 cup (124g)', 'Indian Nutrient Databank'),
('Tomatoes (Ripe, Raw)', 'Vegetables', 18.00, 0.88, 3.89, 0.20, 1.20, '1 medium (123g)', 'USDA FoodData Central'),
('Cucumber (with peel, Raw)', 'Vegetables', 15.00, 0.65, 3.63, 0.11, 0.50, '1 cup sliced (104g)', 'USDA FoodData Central'),
('Carrots (Raw)', 'Vegetables', 41.00, 0.93, 9.58, 0.24, 2.80, '1 medium (61g)', 'USDA FoodData Central'),
('Green Peas (Boiled)', 'Vegetables', 84.00, 5.36, 15.63, 0.22, 5.50, '1 cup (160g)', 'Indian Nutrient Databank'),

-- Fruits
('Apple (with skin, Raw)', 'Fruits', 52.00, 0.26, 13.81, 0.17, 2.40, '1 medium (182g)', 'USDA FoodData Central'),
('Banana (Raw)', 'Fruits', 89.00, 1.09, 22.84, 0.33, 2.60, '1 medium (118g)', 'USDA FoodData Central'),
('Orange (Navel, Raw)', 'Fruits', 47.00, 0.94, 11.75, 0.12, 2.40, '1 medium (131g)', 'USDA FoodData Central'),
('Papaya (Raw)', 'Fruits', 43.00, 0.47, 10.82, 0.26, 1.70, '1 cup (145g)', 'Indian Nutrient Databank'),
('Guava (Amrood, Raw)', 'Fruits', 68.00, 2.55, 14.32, 0.95, 5.40, '1 fruit (55g)', 'Indian Nutrient Databank'),

-- Nuts, Seeds & Healthy Fats
('Almonds (Raw)', 'Nuts & Seeds', 579.00, 21.15, 21.55, 49.93, 12.50, '1 oz / 23 kernels (28g)', 'USDA FoodData Central'),
('Walnuts (Raw)', 'Nuts & Seeds', 654.00, 15.23, 13.71, 65.21, 6.70, '1 oz / 14 halves (28g)', 'USDA FoodData Central'),
('Chia Seeds', 'Nuts & Seeds', 486.00, 16.54, 42.12, 30.74, 34.40, '1 tbsp (12g)', 'USDA FoodData Central'),
('Peanut Butter (Natural)', 'Nuts & Seeds', 588.00, 25.09, 20.08, 50.39, 6.00, '2 tbsp (32g)', 'USDA FoodData Central'),
('Olive Oil (Extra Virgin)', 'Oils & Fats', 884.00, 0.00, 0.00, 100.00, 0.00, '1 tbsp (14g)', 'USDA FoodData Central');

-- User accounts and account-specific records are created only through authenticated APIs.
