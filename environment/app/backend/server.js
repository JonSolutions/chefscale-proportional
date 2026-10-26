const express = require('express');
const cors = require('cors');
const store = require('./store');

const app = express();
app.use(cors());
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.get('/api/recipes', (req, res) => {
  res.json(store.listRecipes());
});

app.get('/api/recipes/archived', (req, res) => {
  res.json(store.listArchivedRecipes());
});

app.post('/api/recipes', (req, res) => {
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    return res.status(400).json({ error: 'name is required' });
  }
  res.status(201).json(store.createRecipe(name));
});

app.delete('/api/recipes/:id', (req, res) => {
  const id = req.params.id;
  const ok = store.deleteRecipe(id);
  if (!ok) {
    return res.status(404).json({ error: `no recipe with id ${id}` });
  }
  res.status(200).json({ deleted: true, id });
});

app.post('/api/recipes/:id/restore', (req, res) => {
  const id = Number(req.params.id);
  const recipe = store.findRecipe(id);
  if (!recipe) {
    return res.status(404).json({ error: `no recipe with id ${id}` });
  }
  res.status(200).json(store.enrichRecipe(store.restoreRecipe(recipe)));
});

app.post('/api/recipes/:id/duplicate', (req, res) => {
  const id = Number(req.params.id);
  const recipe = store.findRecipe(id);
  if (!recipe) {
    return res.status(404).json({ error: `no recipe with id ${id}` });
  }
  res.status(201).json(store.duplicateRecipe(recipe));
});

app.post('/api/recipes/:id/ingredients', (req, res) => {
  const id = Number(req.params.id);
  const recipe = store.findRecipe(id);
  if (!recipe) {
    return res.status(404).json({ error: `no recipe with id ${id}` });
  }
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const amount = Number(req.body.amount);
  if (!name || !Number.isFinite(amount) || amount < 0) {
    return res.status(400).json({ error: 'name and a non-negative amount are required' });
  }
  store.addIngredient(recipe, { name, amount, calories: Number(req.body.calories) || 0 });
  res.status(201).json(store.enrichRecipe(recipe));
});

app.delete('/api/recipes/:recipeId/ingredients/:ingId', (req, res) => {
  const recipeId = Number(req.params.recipeId);
  const ingredientId = Number(req.params.ingId);
  const recipe = store.findRecipe(recipeId);
  if (!recipe) {
    return res.status(404).json({ error: `no recipe with id ${recipeId}` });
  }
  const ok = store.removeIngredient(recipe, ingredientId);
  if (!ok) {
    return res.status(404).json({ error: `no ingredient with id ${ingredientId}` });
  }
  res.status(200).json(store.enrichRecipe(recipe));
});

app.put('/api/recipes/:recipeId/ingredients/:ingId', (req, res) => {
  const recipeId = Number(req.params.recipeId);
  const ingredientId = Number(req.params.ingId);
  const recipe = store.findRecipe(recipeId);
  if (!recipe) {
    return res.status(404).json({ error: `no recipe with id ${recipeId}` });
  }
  const ingredient = store.findIngredient(recipe, ingredientId);
  if (!ingredient) {
    return res.status(404).json({ error: `no ingredient with id ${ingredientId}` });
  }
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name) {
    return res.status(400).json({ error: 'name is required' });
  }
  store.renameIngredient(ingredient, name);
  res.status(200).json(store.enrichRecipe(recipe));
});

app.put('/api/recipes/:id/system', (req, res) => {
  const id = Number(req.params.id);
  const recipe = store.findRecipe(id);
  if (!recipe) {
    return res.status(404).json({ error: `no recipe with id ${id}` });
  }
  res.status(200).json(store.toggleSystem(recipe));
});

app.post('/api/recipes/:targetId/merge', (req, res) => {
  const targetId = Number(req.params.targetId);
  const sourceId = Number(req.body.sourceId);
  const target = store.findRecipe(targetId);
  const source = store.findRecipe(sourceId);
  if (!target || !source) {
    return res.status(404).json({ error: 'both recipes must exist' });
  }
  if (target.id === source.id) {
    return res.status(400).json({ error: 'a recipe cannot be merged into itself' });
  }
  res.status(200).json(store.enrichRecipe(store.mergeRecipes(target, source)));
});

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`ChefScale backend listening on port ${PORT}`);
});

module.exports = app;
