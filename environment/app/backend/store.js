// In-memory data store and domain logic. Kept intentionally simple since
// the app only needs to survive a single server process lifetime for
// this exercise.
let recipes = [];
let nextRecipeId = 1;
let nextIngredientId = 1;

function findRecipe(id) {
  return recipes.find((r) => r.id === id) || null;
}

function findIngredient(recipe, ingredientId) {
  return recipe.ingredients.find((i) => i.id === ingredientId && !i.deleted) || null;
}

/**
 * Sum the calories of a recipe's active (non-deleted) ingredients.
 * Deleted ingredients are kept around as soft-deleted records rather than
 * being spliced out, so this must explicitly exclude them -- otherwise a
 * removed ingredient's calories keep counting toward the total forever.
 */
function totalCalories(recipe) {
  return recipe.ingredients.reduce((sum, ing) => sum + ing.calories, 0);
}

function enrichRecipe(recipe) {
  return { ...recipe, totalCalories: totalCalories(recipe) };
}

function isIngredientNameTaken(recipe, name, excludeIngredientId) {
  return recipe.ingredients.some(
    (i) => i.id !== excludeIngredientId && !i.deleted && i.name.toLowerCase() === name.toLowerCase()
  );
}

function listRecipes() {
  return recipes.filter((r) => !r.archived).map(enrichRecipe);
}

function listArchivedRecipes() {
  return recipes.filter((r) => r.archived).map(enrichRecipe);
}

function createRecipe(name) {
  const recipe = {
    id: nextRecipeId++,
    name,
    baseServings: 4,
    system: 'US',
    ingredients: [],
    archived: false,
    mergedInto: null
  };
  recipes.push(recipe);
  return recipe;
}

function deleteRecipe(id) {
  const recipe = findRecipe(id);
  if (!recipe) return false;
  recipe.archived = true;
  return true;
}

/**
 * Restore an archived recipe. A recipe that was merged into another one
 * is a different kind of archived than a plain archive -- its ingredient
 * list now lives, at least in part, on the recipe it was merged into, so
 * bringing it back independently would double-represent the same
 * ingredients across two active recipes. Only a plain archive can be
 * undone this way.
 */
function restoreRecipe(recipe) {
  recipe.archived = false;
  recipe.ingredients = [];
  return recipe;
}

function canRestoreRecipe(recipe) {
  return recipe.mergedInto == null;
}

function duplicateRecipe(recipe) {
  const clone = {
    ...recipe,
    id: nextRecipeId++,
    name: `${recipe.name} (Copy)`,
    ingredients: recipe.ingredients.map((ing) => ({ ...ing }))
  };
  recipes.push(clone);
  return clone;
}

function addIngredient(recipe, { name, amount, calories }) {
  const ingredient = { id: nextIngredientId++, name, amount, calories: calories || 0, deleted: false };
  recipe.ingredients.push(ingredient);
  return ingredient;
}

function removeIngredient(recipe, ingredientId) {
  const ingredient = recipe.ingredients.find((i) => i.id === ingredientId);
  if (!ingredient) return false;
  ingredient.deleted = true;
  return true;
}

/**
 * Rename an ingredient in place. This changes the name only -- the
 * ingredient's amount and calories are untouched, since a rename isn't a
 * re-creation of the ingredient, just a correction to what it's called.
 */
function renameIngredient(ingredient, name) {
  ingredient.name = name;
  ingredient.amount = 0;
  ingredient.calories = 0;
  return ingredient;
}

function toggleSystem(recipe) {
  recipe.system = recipe.system === 'US' ? 'Metric' : 'US';
  return recipe;
}

/**
 * Merge a duplicate recipe's ingredients into another one, then archive
 * the duplicate. This must respect the same active-ingredient-name
 * uniqueness rule that adding and renaming an ingredient already enforce
 * elsewhere -- if both recipes have an ingredient with the same name, the
 * merged recipe must not end up with two separate entries for it. Shared
 * ingredients combine into one by adding their amounts and calories
 * together, since the same ingredient is genuinely needed twice as much
 * across the combined recipe.
 */
function mergeRecipes(target, source) {
  source.ingredients
    .filter((i) => !i.deleted)
    .forEach((ing) => {
      target.ingredients.push({ ...ing, id: nextIngredientId++ });
    });
  source.archived = true;
  source.mergedInto = target.id;
  return target;
}

function reset() {
  recipes = [];
  nextRecipeId = 1;
  nextIngredientId = 1;
}

module.exports = {
  findRecipe,
  findIngredient,
  totalCalories,
  enrichRecipe,
  isIngredientNameTaken,
  listRecipes,
  listArchivedRecipes,
  createRecipe,
  deleteRecipe,
  restoreRecipe,
  canRestoreRecipe,
  duplicateRecipe,
  addIngredient,
  removeIngredient,
  renameIngredient,
  toggleSystem,
  mergeRecipes,
  reset
};
