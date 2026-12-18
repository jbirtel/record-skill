// Mode: e2e. Prove that a flow works: one chapter per part, one check per claim.
// A summary card with the pass count is added automatically at the end.
// Runs against the bundled demo page; copy it and swap in your app's locators and captions.
export default async (page, kit) => {
  await kit.intro({
    scenario: 'Demo-Shop mit drei Bestellungen, Beispieldaten ohne Backend',
    shows: 'Die Suche filtert die Liste, und der Export meldet die Zeilenzahl',
    // A picture of what the video is about: here the order list as it is right now.
    teaser: page.locator('.card').first(),
  });

  await kit.chapter('Suche', 'Die Liste filtert nach Kundennamen');
  await kit.type(page.getByLabel('Kunde suchen'), 'Hopper');
  await kit.check('Nur Grace Hopper bleibt sichtbar', async () =>
    (await page.locator('#rows tr:visible').count()) === 1 && (await page.getByText('Grace Hopper').isVisible()));
  await kit.check('Zähler zeigt 1 Bestellung', async () => (await page.locator('#count').textContent()).startsWith('1 '));
  await page.getByLabel('Kunde suchen').fill('');

  await kit.chapter('Export', 'Der Export meldet die Zeilenzahl');
  await page.getByRole('button', { name: 'Export' }).click();
  // waitFor throws on timeout, which counts as a failed check.
  await kit.check('Erfolgsmeldung erscheint', () => page.getByRole('status').waitFor({ timeout: 3000 }));
  await kit.check('Meldung nennt 3 Zeilen', async () => (await page.getByRole('status').textContent()).includes('3 Zeilen'));
};
