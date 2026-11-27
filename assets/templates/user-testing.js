// Mode: user-testing. A calm walkthrough of a task, the way a test participant would do it.
// Captions phrase each step as the task given to the participant; pacing is slow on purpose.
// Runs against the bundled demo page; copy it and swap in your app's locators and captions.
export default async (page, kit) => {
  await kit.chapter('Aufgabe', 'Finde die Bestellung von Alan Turing und exportiere die Liste');

  await kit.step('Zuerst: nach dem Kunden suchen');
  await kit.type(page.getByLabel('Kunde suchen'), 'Turing');
  await kit.hold(1200);

  await kit.step('Gefunden: die Bestellung steht in der Liste');
  await kit.highlight(page.getByRole('cell', { name: 'Alan Turing' }), '', { ms: 1600 });

  await kit.step('Dann: Suche leeren und exportieren');
  await page.getByLabel('Kunde suchen').fill('');
  await kit.hold(600);
  await page.getByRole('button', { name: 'Export' }).click();
  await page.getByRole('status').waitFor();
  await kit.hold(1500);
};
