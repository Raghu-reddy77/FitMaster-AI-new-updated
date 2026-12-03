(function exposeMealDraft(global) {
  let nextDraftId = 1;
  const nutrientFields = ['calories', 'protein', 'carbs', 'fat', 'fibre'];

  function scaledValue(per100g, quantity) {
    return Number(((Number(per100g) || 0) * quantity / 100).toFixed(2));
  }

  function isValidQuantity(quantity) {
    return Number.isFinite(quantity) && quantity >= 1 && quantity <= 5000;
  }

  function createItem(food, quantity) {
    const grams = Number(quantity);
    if (!isValidQuantity(grams)) {
      throw new Error('Food quantity must be between 1 and 5000 grams.');
    }

    const isCustom = food.custom_food_id !== undefined && food.custom_food_id !== null;
    const referenceId = Number(isCustom ? food.custom_food_id : food.food_id);
    if (!Number.isInteger(referenceId) || referenceId < 1) {
      throw new Error('Select a valid food before adding it to the meal.');
    }
    return {
      draft_id: `food-draft-${nextDraftId++}`,
      food_id: isCustom ? null : referenceId,
      custom_food_id: isCustom ? referenceId : null,
      food_name: food.food_name,
      isCustom,
      quantity_grams: grams,
      calories_per_100g: Number(food.calories_per_100g) || 0,
      protein_per_100g: Number(food.protein_per_100g) || 0,
      carbs_per_100g: Number(food.carbs_per_100g) || 0,
      fat_per_100g: Number(food.fat_per_100g) || 0,
      fibre_per_100g: Number(food.fibre_per_100g) || 0,
      calories: scaledValue(food.calories_per_100g, grams),
      protein: scaledValue(food.protein_per_100g, grams),
      carbs: scaledValue(food.carbs_per_100g, grams),
      fat: scaledValue(food.fat_per_100g, grams),
      fibre: scaledValue(food.fibre_per_100g, grams)
    };
  }

  function updateQuantity(items, draftId, quantity) {
    const grams = Number(quantity);
    if (!isValidQuantity(grams)) {
      throw new Error('Food quantity must be between 1 and 5000 grams.');
    }
    return items.map((item) => item.draft_id === draftId
      ? createItem(item.isCustom ? { ...item, custom_food_id: item.custom_food_id } : item, grams)
      : item);
  }

  function removeItem(items, draftId) {
    return items.filter((item) => item.draft_id !== draftId);
  }

  function calculateTotals(items) {
    return nutrientFields.reduce((totals, field) => {
      totals[field] = Number(items.reduce((sum, item) => sum + Number(item[field] || 0), 0).toFixed(2));
      return totals;
    }, {});
  }

  function toApiItems(items) {
    return items.map((item) => ({
      ...(item.isCustom ? { custom_food_id: item.custom_food_id } : { food_id: item.food_id }),
      quantity_grams: item.quantity_grams
    }));
  }

  global.MealDraft = Object.freeze({
    createItem,
    updateQuantity,
    removeItem,
    calculateTotals,
    toApiItems,
    isValidQuantity
  });
}(window));
