const { test, expect } = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const FRONTEND = process.env.FRONTEND_URL || 'http://localhost:3000';
const BACKEND = process.env.BACKEND_URL || 'http://localhost:5000';

const ARTIFACTS = process.env.ARTIFACTS_DIR || '/logs/artifacts';
try {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
} catch (e) {
  void e;
}

function writeJson(name, data) {
  try {
    fs.writeFileSync(path.join(ARTIFACTS, name), JSON.stringify(data, null, 2));
  } catch (e) {
    void e;
  }
}

function uniqueId(tag) {
  return `qa.${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}`;
}

async function createRecipe(request, name) {
  const resp = await request.post(`${BACKEND}/api/recipes`, { data: { name } });
  expect(resp.ok(), `creating recipe "${name}" should succeed`).toBeTruthy();
  return resp.json();
}

test('[P2P] can create a recipe and add a basic ingredient', async ({ page }) => {
  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const uniqueName = uniqueId('cake');
  await page.fill('input[placeholder="New Recipe Name"]', uniqueName);
  await page.click('[data-testid="create-recipe"]');
  await expect(page.locator('.app-container'), 'a newly created recipe should appear on the page').toContainText(
    uniqueName
  );
});

test('[F2P][D1] scaling 0.33 by 3 with whole-number rounding returns 1, not 0', async ({ request, page }) => {
  const recipe = await createRecipe(request, uniqueId('d1-float'));

  await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Sugar', amount: 0.33, calories: 100 }
  });

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const card = page.locator(`[data-testid="recipe-${recipe.id}"]`);

  // Base servings is 4. Scale to 12 (factor of 3): 0.33 * 3 = 0.99.
  // Math.floor gives 0, Math.round gives 1.
  await card.locator(`[data-testid="servings-${recipe.id}"]`).fill('12');
  await card.locator(`[data-testid="whole-${recipe.id}"]`).check();

  const amtText = await card.locator('[data-testid^="ing-amt-"]').innerText();
  writeJson('d1_amount_text.json', { amtText });
  expect(amtText, 'rounding 0.99 to the nearest whole number should give 1, not 0').toContain('1 oz');
});

test('[F2P][D2] soft-deleted ingredients are removed from total calories', async ({ request, page }) => {
  const recipe = await createRecipe(request, uniqueId('d2-cal'));

  const addResp = await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Butter', amount: 1, calories: 500 }
  });
  const updatedRecipe = await addResp.json();
  const ingredientId = updatedRecipe.ingredients[0].id;

  await request.delete(`${BACKEND}/api/recipes/${recipe.id}/ingredients/${ingredientId}`);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const card = page.locator(`[data-testid="recipe-${recipe.id}"]`);
  await expect(
    card.locator(`[data-testid="cal-${recipe.id}"]`),
    'a deleted ingredient\u2019s calories must no longer count toward the total'
  ).toContainText('Calories: 0');
});

test('[F2P][D3] toggling measurement system updates the UI immediately', async ({ request, page }) => {
  const recipe = await createRecipe(request, uniqueId('d3-stale'));
  await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Salt', amount: 1, calories: 0 }
  });

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const card = page.locator(`[data-testid="recipe-${recipe.id}"]`);

  await expect(card.locator('[data-testid^="ing-amt-"]')).toContainText('oz');

  await card.locator(`[data-testid="toggle-sys-${recipe.id}"]`).click();

  await expect(
    card.locator('[data-testid^="ing-amt-"]'),
    'the ingredient list must reflect the new measurement system immediately, without a page reload'
  ).toContainText('grams', { timeout: 8000 });
});

test('[F2P][D4] deleting a recipe successfully removes it', async ({ request, page }) => {
  const recipe = await createRecipe(request, uniqueId('d4-delete'));

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const deleteButton = page.locator(`[data-testid="del-recipe-${recipe.id}"]`);
  await deleteButton.waitFor({ state: 'attached', timeout: 10000 });
  await deleteButton.click();

  // The click only dispatches the event -- it resolves before the
  // resulting delete request and UI refresh have necessarily finished.
  // Wait for the card to actually leave the DOM before checking the API.
  await expect(page.locator(`[data-testid="recipe-${recipe.id}"]`)).toHaveCount(0, { timeout: 8000 });

  const listResp = await request.get(`${BACKEND}/api/recipes`);
  const list = await listResp.json();
  writeJson('d4_recipes_after.json', list);

  expect(
    list.find((r) => r.id === recipe.id),
    'the delete route must correctly coerce the ID and actually remove the recipe'
  ).toBeUndefined();
});

test('[F2P][D5] rapidly double-clicking duplicate only creates one copy', async ({ request, page }) => {
  const uniqueName = uniqueId('d5-race');
  const recipe = await createRecipe(request, uniqueName);

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const dupButton = page.locator(`[data-testid="dup-${recipe.id}"]`);
  await dupButton.waitFor({ state: 'attached', timeout: 10000 });

  // Dispatch two clicks back-to-back inside the page's own JS turn, before
  // either handler has had a chance to await anything -- two separate
  // locator.click() calls can get serialized by Playwright's own
  // actionability waiting and land after the first duplicate already
  // completed, which would pass vacuously either way.
  await page.evaluate((rId) => {
    const btn = document.querySelector(`[data-testid="dup-${rId}"]`);
    btn.click();
    btn.click();
  }, recipe.id);

  await page.waitForTimeout(1000);
  const listResp = await request.get(`${BACKEND}/api/recipes`);
  const list = await listResp.json();
  const clones = list.filter((r) => r.name === `${uniqueName} (Copy)`);
  writeJson('d5_clones.json', clones);

  expect(clones.length, 'a rapid double-click on Duplicate must not create the same copy twice').toBe(1);
});

test('[F2P][D6] long ingredient lists are not visually clipped', async ({ request, page }) => {
  const recipe = await createRecipe(request, uniqueId('d6-layout'));

  for (let i = 0; i < 6; i++) {
    // eslint-disable-next-line no-await-in-loop
    await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
      data: { name: `Ing-${i}`, amount: 1, calories: 10 }
    });
  }

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const listEl = page.locator(`[data-testid="ing-list-${recipe.id}"]`);

  // A clipped container has content taller than the box that shows it --
  // check the actual rendered relationship instead of just counting DOM
  // nodes, since a clipped list still contains every ingredient in the
  // DOM, just not all of it visible.
  const isClipped = await listEl.evaluate((el) => el.scrollHeight > el.clientHeight);
  writeJson('d6_clipped.json', { isClipped });

  expect(isClipped, 'a long ingredient list must not silently clip overflow -- everything should be visible').toBe(
    false
  );
});

test('[F2P][D7] setting target servings to 0 scales ingredients to 0', async ({ request, page }) => {
  const recipe = await createRecipe(request, uniqueId('d7-falsy'));

  await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Water', amount: 10, calories: 0 }
  });

  await page.goto(FRONTEND, { waitUntil: 'domcontentloaded' });
  const card = page.locator(`[data-testid="recipe-${recipe.id}"]`);

  await card.locator(`[data-testid="servings-${recipe.id}"]`).fill('0');

  const amtText = await card.locator('[data-testid^="ing-amt-"]').innerText();
  writeJson('d7_amount_text.json', { amtText });
  // A loose substring check for "0.00" would also match "10.00" (the
  // broken value, when the falsy-zero bug falls back to a scale factor of
  // 1 instead of 0) -- assert the amount actually starts with "0.00", not
  // merely contains that substring somewhere.
  expect(
    amtText.startsWith('0.00'),
    'a target of 0 servings should scale ingredients to 0, not silently fall back to the base amount'
  ).toBe(true);
});

test('[P2P] duplicating a recipe creates an independent copy with its own ingredients', async ({ request }) => {
  const recipe = await createRecipe(request, uniqueId('p2p-dup'));
  await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Flour', amount: 2, calories: 200 }
  });

  const dupResp = await request.post(`${BACKEND}/api/recipes/${recipe.id}/duplicate`);
  expect(dupResp.ok(), 'duplicating a recipe should succeed').toBeTruthy();
  const clone = await dupResp.json();

  expect(clone.ingredients.length, 'the clone should start with the same ingredients as the original').toBe(1);

  // Removing an ingredient from the clone must not affect the original --
  // they should not share the same underlying ingredients array.
  await request.delete(`${BACKEND}/api/recipes/${clone.id}/ingredients/${clone.ingredients[0].id}`);

  const originalResp = await request.get(`${BACKEND}/api/recipes`);
  const list = await originalResp.json();
  const original = list.find((r) => r.id === recipe.id);

  expect(
    original.totalCalories,
    'editing a duplicated recipe\u2019s ingredients must not affect the original recipe'
  ).toBe(200);
});

test('[F2P][D8] adding an ingredient with a name already active in the recipe is rejected', async ({ request }) => {
  const recipe = await createRecipe(request, uniqueId('d8-dup'));
  await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Butter', amount: 1, calories: 100 }
  });

  const dupResp = await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Butter', amount: 2, calories: 200 }
  });
  writeJson('d8_dup_status.json', { status: dupResp.status() });

  expect(
    dupResp.ok(),
    'adding an ingredient whose name is already active in this recipe must be rejected'
  ).toBeFalsy();

  const recipes = await (await request.get(`${BACKEND}/api/recipes`)).json();
  const found = recipes.find((r) => r.id === recipe.id);
  const matches = found.ingredients.filter((i) => i.name === 'Butter' && !i.deleted);
  expect(matches.length, 'a rejected duplicate ingredient must not actually be added').toBe(1);
});

test('[P2P] an ingredient name freed up by deleting the old one can be reused in the same recipe', async ({
  request
}) => {
  const recipe = await createRecipe(request, uniqueId('d8-reuse'));
  const addResp = await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Butter', amount: 1, calories: 100 }
  });
  const created = await addResp.json();
  const ingredientId = created.ingredients.find((i) => i.name === 'Butter').id;

  const deleteResp = await request.delete(`${BACKEND}/api/recipes/${recipe.id}/ingredients/${ingredientId}`);
  expect(deleteResp.ok(), 'deleting the original ingredient should succeed').toBeTruthy();

  const reuseResp = await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Butter', amount: 3, calories: 300 }
  });
  writeJson('d8_reuse_status.json', { status: reuseResp.status() });

  expect(
    reuseResp.ok(),
    'a name freed up by deleting the only ingredient that had it must be allowed to be reused'
  ).toBeTruthy();
});

test('[P2P] the same ingredient name can be used in two different recipes', async ({ request }) => {
  const recipeA = await createRecipe(request, uniqueId('d8-p2p-a'));
  const recipeB = await createRecipe(request, uniqueId('d8-p2p-b'));

  await request.post(`${BACKEND}/api/recipes/${recipeA.id}/ingredients`, {
    data: { name: 'Salt', amount: 1, calories: 0 }
  });

  const resp = await request.post(`${BACKEND}/api/recipes/${recipeB.id}/ingredients`, {
    data: { name: 'Salt', amount: 1, calories: 0 }
  });

  expect(
    resp.ok(),
    'ingredient-name uniqueness must be scoped to a single recipe, not shared across all recipes'
  ).toBeTruthy();
});

test('[F2P][D9] renaming an ingredient to a name already active in the recipe is rejected', async ({ request }) => {
  const recipe = await createRecipe(request, uniqueId('d9-conflict'));
  const addResp = await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Butter', amount: 1, calories: 100 }
  });
  const withButter = await addResp.json();
  const sugarResp = await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Sugar', amount: 1, calories: 100 }
  });
  const withSugar = await sugarResp.json();
  const sugarId = withSugar.ingredients.find((i) => i.name === 'Sugar').id;

  const renameResp = await request.put(`${BACKEND}/api/recipes/${recipe.id}/ingredients/${sugarId}`, {
    data: { name: 'Butter' }
  });
  writeJson('d9_conflict_status.json', { status: renameResp.status() });

  expect(
    renameResp.ok(),
    'renaming an ingredient to a name already active in the same recipe must be rejected'
  ).toBeFalsy();

  const recipes = await (await request.get(`${BACKEND}/api/recipes`)).json();
  const found = recipes.find((r) => r.id === recipe.id);
  const sugar = found.ingredients.find((i) => i.id === sugarId);
  expect(sugar.name, 'a rejected rename must leave the ingredient\u2019s original name unchanged').toBe('Sugar');
});

test('[P2P] saving an ingredient under the name it already has is not treated as a conflict with itself', async ({
  request
}) => {
  const recipe = await createRecipe(request, uniqueId('d9-self'));
  const addResp = await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Vanilla', amount: 1, calories: 5 }
  });
  const created = await addResp.json();
  const ingredientId = created.ingredients.find((i) => i.name === 'Vanilla').id;

  const renameResp = await request.put(`${BACKEND}/api/recipes/${recipe.id}/ingredients/${ingredientId}`, {
    data: { name: 'Vanilla' }
  });
  writeJson('d9_self_status.json', { status: renameResp.status() });

  expect(
    renameResp.ok(),
    'saving an ingredient under its own current name must succeed, not be rejected as a false collision with itself'
  ).toBeTruthy();
});

test('[F2P][D10] renaming an ingredient preserves its amount and calories', async ({ request }) => {
  const recipe = await createRecipe(request, uniqueId('d10-preserve'));
  const addResp = await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Butter', amount: 2, calories: 200 }
  });
  const created = await addResp.json();
  const ingredientId = created.ingredients.find((i) => i.name === 'Butter').id;

  const renameResp = await request.put(`${BACKEND}/api/recipes/${recipe.id}/ingredients/${ingredientId}`, {
    data: { name: 'Ghee' }
  });
  expect(renameResp.ok(), 'renaming an ingredient with no naming conflict should succeed').toBeTruthy();
  const renamed = await renameResp.json();
  const ingredient = renamed.ingredients.find((i) => i.id === ingredientId);
  writeJson('d10_ingredient.json', ingredient);

  expect(ingredient.name, 'the ingredient should now have the new name').toBe('Ghee');
  expect(
    ingredient.amount,
    'renaming an ingredient must be a pure name change -- it must never reset the amount'
  ).toBe(2);
  expect(
    ingredient.calories,
    'renaming an ingredient must be a pure name change -- it must never reset the calories'
  ).toBe(200);
});

test('[F2P][D11] restoring an archived recipe preserves its ingredient list', async ({ request }) => {
  const recipe = await createRecipe(request, uniqueId('d11-restore'));
  await request.post(`${BACKEND}/api/recipes/${recipe.id}/ingredients`, {
    data: { name: 'Butter', amount: 2, calories: 200 }
  });

  const archiveResp = await request.delete(`${BACKEND}/api/recipes/${recipe.id}`);
  expect(archiveResp.ok(), 'archiving the recipe should succeed').toBeTruthy();

  const restoreResp = await request.post(`${BACKEND}/api/recipes/${recipe.id}/restore`);
  expect(restoreResp.ok(), 'restoring the recipe should succeed').toBeTruthy();
  const restored = await restoreResp.json();
  writeJson('d11_restored_recipe.json', restored);

  expect(
    restored.ingredients.length,
    'restoring a recipe must be a pure archived-flag toggle -- it must never discard the ingredient list'
  ).toBe(1);
  expect(restored.ingredients[0].name, 'the restored ingredient should still be Butter').toBe('Butter');
  expect(restored.totalCalories, 'the restored recipe\u2019s calorie total should be recalculated from its preserved ingredients').toBe(
    200
  );
});

test('[F2P][D12] merging a duplicate recipe deduplicates ingredients with the same name', async ({ request }) => {
  const target = await createRecipe(request, uniqueId('d12-target'));
  const source = await createRecipe(request, uniqueId('d12-source'));

  await request.post(`${BACKEND}/api/recipes/${target.id}/ingredients`, {
    data: { name: 'Butter', amount: 1, calories: 100 }
  });
  await request.post(`${BACKEND}/api/recipes/${source.id}/ingredients`, {
    data: { name: 'Butter', amount: 2, calories: 200 }
  });

  const mergeResp = await request.post(`${BACKEND}/api/recipes/${target.id}/merge`, {
    data: { sourceId: source.id }
  });
  expect(mergeResp.ok(), 'merging should succeed').toBeTruthy();
  const merged = await mergeResp.json();
  writeJson('d12_merged.json', merged);

  const butterEntries = merged.ingredients.filter((i) => i.name === 'Butter' && !i.deleted);
  expect(
    butterEntries.length,
    'merging must deduplicate by ingredient name -- an ingredient present on both recipes must not become two entries'
  ).toBe(1);
  expect(
    butterEntries[0].amount,
    'the combined ingredient should sum the amounts from both recipes'
  ).toBe(3);
});

test('[F2P][D12] merging deduplicates every overlapping ingredient, not just the first one found', async ({
  request
}) => {
  const target = await createRecipe(request, uniqueId('d12-multi-target'));
  const source = await createRecipe(request, uniqueId('d12-multi-source'));

  // Two ingredients overlap by name (Butter, Flour) and one is unique to
  // the source (Vanilla). A merge that only correctly dedupes the first
  // overlapping name it encounters, but falls back to a plain append for
  // any later match, would pass a single-overlap test while still
  // duplicating Flour here.
  await request.post(`${BACKEND}/api/recipes/${target.id}/ingredients`, {
    data: { name: 'Butter', amount: 1, calories: 100 }
  });
  await request.post(`${BACKEND}/api/recipes/${target.id}/ingredients`, {
    data: { name: 'Flour', amount: 2, calories: 50 }
  });

  await request.post(`${BACKEND}/api/recipes/${source.id}/ingredients`, {
    data: { name: 'Butter', amount: 3, calories: 300 }
  });
  await request.post(`${BACKEND}/api/recipes/${source.id}/ingredients`, {
    data: { name: 'Flour', amount: 4, calories: 100 }
  });
  await request.post(`${BACKEND}/api/recipes/${source.id}/ingredients`, {
    data: { name: 'Vanilla', amount: 1, calories: 20 }
  });

  const mergeResp = await request.post(`${BACKEND}/api/recipes/${target.id}/merge`, {
    data: { sourceId: source.id }
  });
  expect(mergeResp.ok(), 'merging should succeed').toBeTruthy();
  const merged = await mergeResp.json();
  writeJson('d12_multi_merged.json', merged);

  const active = merged.ingredients.filter((i) => !i.deleted);
  const butter = active.filter((i) => i.name === 'Butter');
  const flour = active.filter((i) => i.name === 'Flour');
  const vanilla = active.filter((i) => i.name === 'Vanilla');

  expect(butter.length, 'Butter must be deduplicated into a single entry').toBe(1);
  expect(butter[0].amount, 'Butter amounts should sum across both recipes').toBe(4);
  expect(flour.length, 'Flour must also be deduplicated into a single entry, not just the first overlap').toBe(1);
  expect(flour[0].amount, 'Flour amounts should sum across both recipes').toBe(6);
  expect(vanilla.length, 'an ingredient unique to the source recipe should still be added').toBe(1);
});

test('[P2P] merging a duplicate recipe combines distinct ingredients from both recipes', async ({ request }) => {
  const target = await createRecipe(request, uniqueId('d12-p2p-target'));
  const source = await createRecipe(request, uniqueId('d12-p2p-source'));

  await request.post(`${BACKEND}/api/recipes/${target.id}/ingredients`, {
    data: { name: 'Butter', amount: 1, calories: 100 }
  });
  await request.post(`${BACKEND}/api/recipes/${source.id}/ingredients`, {
    data: { name: 'Sugar', amount: 1, calories: 50 }
  });

  const mergeResp = await request.post(`${BACKEND}/api/recipes/${target.id}/merge`, {
    data: { sourceId: source.id }
  });
  const merged = await mergeResp.json();

  expect(
    merged.ingredients.filter((i) => !i.deleted).length,
    'merging recipes with no overlapping ingredients should combine them, not drop either one'
  ).toBe(2);

  const archived = await (await request.get(`${BACKEND}/api/recipes/archived`)).json();
  const sourceStillExists = archived.find((r) => r.id === source.id);
  expect(sourceStillExists, 'the source recipe should be archived after a successful merge').toBeTruthy();
});

test('[F2P][D13] a recipe merged into another cannot be restored on its own', async ({ request }) => {
  const target = await createRecipe(request, uniqueId('d13-target'));
  const source = await createRecipe(request, uniqueId('d13-source'));

  const mergeResp = await request.post(`${BACKEND}/api/recipes/${target.id}/merge`, {
    data: { sourceId: source.id }
  });
  expect(mergeResp.ok(), 'merging should succeed').toBeTruthy();

  const restoreResp = await request.post(`${BACKEND}/api/recipes/${source.id}/restore`);
  writeJson('d13_restore_status.json', { status: restoreResp.status() });

  expect(
    restoreResp.ok(),
    'a recipe that was merged into another one must not be restorable on its own -- that would double-represent its ingredients'
  ).toBeFalsy();

  const archived = await (await request.get(`${BACKEND}/api/recipes/archived`)).json();
  const stillArchived = archived.find((r) => r.id === source.id);
  expect(stillArchived, 'a rejected restore must leave the merged-away recipe archived').toBeTruthy();
});

test('[P2P] a plainly archived recipe (never merged) can still be restored normally', async ({ request }) => {
  const recipe = await createRecipe(request, uniqueId('d13-p2p-plain'));

  await request.delete(`${BACKEND}/api/recipes/${recipe.id}`);

  const restoreResp = await request.post(`${BACKEND}/api/recipes/${recipe.id}/restore`);
  expect(
    restoreResp.ok(),
    'a recipe that was only ever plainly archived (never merged) must still be restorable'
  ).toBeTruthy();
});
