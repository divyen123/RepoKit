import assert from 'node:assert/strict';

const html = `<!doctype html><html><head><title>Tablet test</title><style>
*{box-sizing:border-box}html{overflow-x:hidden}body{margin:0;font:16px/24px Arial}
main{display:grid;grid-template-columns:760px 495px;width:1255px}
form{padding:28px 60px}button,input{width:180px;height:40px}
.clip{height:30px;width:80px;overflow:hidden}
.brand,.layers{position:relative;height:48px;width:210px}
.brand strong{position:absolute;left:0;top:0}
.brand strong + strong{transform:translate(9px,3px)}
.veil{position:absolute;inset:0;background:grey}
.scroller{width:100px;overflow-x:auto}
.scroller span{display:block;width:400px}
.banner{display:flex;gap:8px}
.banner span{width:50px}
.banner span:last-child{margin-left:100px;transform:translateY(8px)}
.flyout{position:fixed;left:100%;top:0}
</style></head><body>
<main><h1>Start here</h1><form><input aria-label="Email"><button>Sign in now</button></form></main>
<div class="clip"><button>Cut button</button></div>
<div class="brand"><strong>Acme Books</strong><strong>Accounts</strong></div>
<div class="layers"><button>Covered button</button><div class="veil"></div></div>
<div class="scroller"><span>Scrollable example</span></div>
<aside class="flyout"><button>Closed menu</button></aside>
<div class="banner"><span>One</span><span>Two</span><span>Three</span><span>Four</span></div>
</body></html>`;

export async function checkGeometry(page) {
  await page.reload();
  await page.locator('.rk-why .rk-desk-sheet > iframe:visible').waitFor();
  await page.getByRole('main').evaluate((main, source) => {
    const files = new DataTransfer();
    files.items.add(new File([source], 'tablet.html', { type: 'text/html' }));
    for (const type of ['dragenter', 'dragover', 'drop']) main.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: files }));
  }, html);
  await page.getByRole('dialog', { name: 'Open “tablet.html”?' }).getByRole('button', { name: 'Open', exact: true }).click();
  const tablet = () => page.getByRole('button', { name: 'Tablet', exact: true }).click();
  await page.frameLocator('.rk-why .rk-desk-sheet > iframe:visible').getByText('Start here').waitFor();
  await tablet();
  const reasons = page.getByRole('complementary', { name: 'Reasons' });
  const check = async (panel) => {
    for (const title of ['Sticks out of the page', 'Clipped by a parent', 'Control covered by another layer', 'Content overlaps', 'Review alignment and gaps']) {
      await panel.getByText(title).first().waitFor();
    }
    assert.doesNotMatch(await panel.innerText(), /Closed menu|Scrollable example/);
  };
  await check(reasons);
  assert.equal(await reasons.getByText('Review alignment and gaps', { exact: true }).count(), 1);
  await reasons.getByRole('button', { name: /Sticks out.*Start here/ }).click();
  await reasons.getByText(/435px past the right edge of the 820px viewport/).waitFor();
  await reasons.getByRole('tab', { name: 'Container' }).click();
  const status = reasons.getByRole('status');
  await status.filter({ hasText: /435px past/ }).waitFor();
  assert.doesNotMatch(await status.innerText(), /No horizontal overflow/);
  await reasons.getByRole('button', { name: '−1 px' }).click();
  await reasons.getByText(/434px past the right edge/).waitFor();
  await reasons.getByRole('button', { name: 'Reset width' }).click();
  await reasons.getByText(/435px past the right edge/).waitFor();

  await page.evaluate(() => { location.hash = '#/ui-check'; });
  await page.getByRole('complementary', { name: 'What was found' }).waitFor();
  await tablet();
  const findings = page.getByRole('complementary', { name: 'What was found' });
  await check(findings);
  await findings.getByText(/435px past the right edge/).first().waitFor();

  await page.evaluate(() => { location.hash = '#/overflow-scanner'; });
  const scanner = page.getByRole('complementary', { name: 'What does not fit' });
  await check(scanner);
  await scanner.getByRole('button', { name: /Start here/ }).first().click();
  await scanner.getByRole('cell', { name: '435px' }).waitFor();
}
