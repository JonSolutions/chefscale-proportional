import React, { useCallback, useEffect, useState } from 'react';
import * as api from './api';
import './App.css';

function IngredientRow({ ingredient, scaledAmount, unit, onRemove, onRename }) {
  const [renameValue, setRenameValue] = useState('');

  return (
    <div className="ing-row" data-testid={`ing-row-${ingredient.id}`}>
      <span data-testid={`ing-amt-${ingredient.id}`}>
        {scaledAmount} {unit} - {ingredient.name}
      </span>
      <input
        type="text"
        placeholder="Rename"
        value={renameValue}
        onChange={(e) => setRenameValue(e.target.value)}
        data-testid={`ing-rename-input-${ingredient.id}`}
        style={{ width: '80px' }}
      />
      <button
        type="button"
        onClick={() => {
          if (renameValue.trim()) {
            onRename(ingredient.id, renameValue.trim());
            setRenameValue('');
          }
        }}
        data-testid={`ing-rename-save-${ingredient.id}`}
      >
        Save
      </button>
      <button type="button" onClick={onRemove}>
        X
      </button>
    </div>
  );
}

function RecipeCard({
  recipe,
  allRecipes,
  onDelete,
  onDuplicate,
  onToggleSystem,
  onAddIngredient,
  onRemoveIngredient,
  onRenameIngredient,
  onMerge
}) {
  const [targetServings, setTargetServings] = useState(recipe.baseServings);
  const [wholeNumbers, setWholeNumbers] = useState(false);
  const [mergeSourceId, setMergeSourceId] = useState('');
  const otherRecipes = allRecipes.filter((r) => r.id !== recipe.id);

  function handleAddIngredient(e) {
    e.preventDefault();
    const form = e.target;
    const formData = new FormData(form);
    onAddIngredient(recipe.id, {
      name: formData.get('name'),
      amount: formData.get('amount'),
      calories: formData.get('calories')
    });
    form.reset();
  }

  // A target of 0 is a legitimate value (scale everything down to
  // nothing) and must be distinguished from "no target chosen yet" --
  // checking truthiness instead of the actual numeric value would treat 0
  // the same as "unset" and silently fall back to the base servings.
  const scaleFactor = targetServings ? targetServings / recipe.baseServings : 1;
  const unit = recipe.system === 'US' ? 'oz' : 'grams';

  return (
    <div className="recipe-card" data-testid={`recipe-${recipe.id}`}>
      <div className="header-row">
        <h2>{recipe.name}</h2>
        <div>
          <button type="button" onClick={() => onToggleSystem(recipe.id)} data-testid={`toggle-sys-${recipe.id}`}>
            System: {recipe.system}
          </button>
          <button type="button" onClick={() => onDuplicate(recipe.id)} data-testid={`dup-${recipe.id}`}>
            Duplicate
          </button>
          <button
            type="button"
            className="danger"
            onClick={() => onDelete(recipe.id)}
            data-testid={`del-recipe-${recipe.id}`}
          >
            Delete
          </button>
          {otherRecipes.length > 0 && (
            <>
              <select
                value={mergeSourceId}
                onChange={(e) => setMergeSourceId(e.target.value)}
                data-testid={`merge-select-${recipe.id}`}
                style={{ maxWidth: '140px' }}
              >
                <option value="">Merge from...</option>
                {otherRecipes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name.length > 30 ? `${r.name.slice(0, 30)}…` : r.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (mergeSourceId) {
                    onMerge(recipe.id, Number(mergeSourceId));
                    setMergeSourceId('');
                  }
                }}
                data-testid={`merge-btn-${recipe.id}`}
              >
                Merge
              </button>
            </>
          )}
        </div>
      </div>

      <div className="controls">
        <label>
          Target Servings:
          <input
            type="number"
            value={targetServings}
            onChange={(e) => setTargetServings(Number(e.target.value))}
            data-testid={`servings-${recipe.id}`}
            style={{ width: '60px', marginLeft: '10px' }}
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={wholeNumbers}
            onChange={(e) => setWholeNumbers(e.target.checked)}
            data-testid={`whole-${recipe.id}`}
          />{' '}
          Round to Whole
        </label>
        <span data-testid={`cal-${recipe.id}`}>Total Est. Calories: {recipe.totalCalories}</span>
      </div>

      <div className="ingredient-list" data-testid={`ing-list-${recipe.id}`}>
        {recipe.ingredients
          .filter((i) => !i.deleted)
          .map((ing) => {
            const rawAmount = ing.amount * scaleFactor;
            const scaledAmount = wholeNumbers ? Math.floor(rawAmount) : rawAmount.toFixed(2);
            return (
              <IngredientRow
                key={ing.id}
                ingredient={ing}
                scaledAmount={scaledAmount}
                unit={unit}
                onRemove={() => onRemoveIngredient(recipe.id, ing.id)}
                onRename={(ingId, name) => onRenameIngredient(recipe.id, ingId, name)}
              />
            );
          })}
      </div>

      <form onSubmit={handleAddIngredient} style={{ marginTop: '15px' }}>
        <input name="name" placeholder="Ingredient" required />
        <input name="amount" type="number" step="0.01" placeholder="Amount" required style={{ width: '80px' }} />
        <input name="calories" type="number" placeholder="Calories" style={{ width: '80px' }} />
        <button type="submit">Add</button>
      </form>
    </div>
  );
}

function ArchivedRecipeRow({ recipe, onRestore }) {
  return (
    <div className="recipe-card archived-recipe" data-testid={`archived-recipe-${recipe.id}`}>
      <div className="header-row">
        <h2>{recipe.name}</h2>
        <button type="button" onClick={() => onRestore(recipe.id)} data-testid={`restore-${recipe.id}`}>
          Restore
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [recipes, setRecipes] = useState([]);
  const [archivedRecipes, setArchivedRecipes] = useState([]);
  const [newRecipeName, setNewRecipeName] = useState('');
  const [error, setError] = useState('');

  const fetchRecipes = useCallback(async () => {
    setRecipes(await api.getRecipes());
  }, []);
  const fetchArchivedRecipes = useCallback(async () => {
    setArchivedRecipes(await api.getArchivedRecipes());
  }, []);

  useEffect(() => {
    Promise.all([fetchRecipes(), fetchArchivedRecipes()]).catch((e) => setError(e.message));
  }, [fetchRecipes, fetchArchivedRecipes]);

  async function handleCreateRecipe() {
    setError('');
    if (!newRecipeName.trim()) return;
    try {
      await api.createRecipe(newRecipeName.trim());
      setNewRecipeName('');
      await fetchRecipes();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDelete(id) {
    setError('');
    try {
      await api.deleteRecipe(id);
      await Promise.all([fetchRecipes(), fetchArchivedRecipes()]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRestore(id) {
    setError('');
    try {
      await api.restoreRecipe(id);
      await Promise.all([fetchRecipes(), fetchArchivedRecipes()]);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleDuplicate(id) {
    setError('');
    try {
      await api.duplicateRecipe(id);
      await fetchRecipes();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleToggleSystem(id) {
    setError('');
    try {
      await api.toggleSystem(id);
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleAddIngredient(id, payload) {
    setError('');
    try {
      await api.addIngredient(id, payload);
      await fetchRecipes();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRemoveIngredient(recipeId, ingredientId) {
    setError('');
    try {
      await api.removeIngredient(recipeId, ingredientId);
      await fetchRecipes();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleRenameIngredient(recipeId, ingredientId, name) {
    setError('');
    try {
      await api.renameIngredient(recipeId, ingredientId, name);
      await fetchRecipes();
    } catch (err) {
      setError(err.message);
    }
  }

  async function handleMerge(targetId, sourceId) {
    setError('');
    try {
      await api.mergeRecipes(targetId, sourceId);
      // Merging changes the target's ingredient list and archives the
      // source, so both the active and archived lists refresh together.
      await Promise.all([fetchRecipes(), fetchArchivedRecipes()]);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="app-container">
      <h1>ChefScale</h1>

      {error && (
        <div className="banner banner--error" data-testid="error-banner">
          {error}
        </div>
      )}

      <div style={{ marginBottom: '20px' }}>
        <input
          value={newRecipeName}
          onChange={(e) => setNewRecipeName(e.target.value)}
          placeholder="New Recipe Name"
        />
        <button onClick={handleCreateRecipe} data-testid="create-recipe">
          Create
        </button>
      </div>

      {recipes.map((r) => (
        <RecipeCard
          key={r.id}
          recipe={r}
          allRecipes={recipes}
          onDelete={handleDelete}
          onDuplicate={handleDuplicate}
          onToggleSystem={handleToggleSystem}
          onAddIngredient={handleAddIngredient}
          onRemoveIngredient={handleRemoveIngredient}
          onRenameIngredient={handleRenameIngredient}
          onMerge={handleMerge}
        />
      ))}

      {archivedRecipes.length > 0 && (
        <div className="archived-section" data-testid="archived-section">
          <h3>Archived Recipes</h3>
          {archivedRecipes.map((r) => (
            <ArchivedRecipeRow key={r.id} recipe={r} onRestore={handleRestore} />
          ))}
        </div>
      )}
    </div>
  );
}
