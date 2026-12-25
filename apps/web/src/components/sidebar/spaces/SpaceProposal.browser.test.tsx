import "~/index.css";
import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import { render } from "../../../../test/render";
import ChatMarkdown from "../../ChatMarkdown";
import { DEFAULT_SIDEBAR_SPACES_STATE } from "./sidebarSpaces.logic";
import { useSidebarSpacesStore } from "./sidebarSpacesStore";

const proposal = (change: object) =>
  `Here is the plan.\n\n\`\`\`t3-spaces\n${JSON.stringify({ version: 1, changes: [change] })}\n\`\`\`\n`;
const names = () => useSidebarSpacesStore.getState().spaces.map((space) => space.name);

function spaces() {
  const initial = useSidebarSpacesStore.getState();
  useSidebarSpacesStore.setState({
    ...DEFAULT_SIDEBAR_SPACES_STATE,
    spaces: [{ id: "personal", name: "Personal", projectKeys: [] }],
  });
  return { [Symbol.dispose]: () => useSidebarSpacesStore.setState(initial) };
}

it("changes Spaces only on a click, and undoes that until they change again", async () => {
  using _ = spaces();
  await using _screen = await render(
    <ChatMarkdown
      previewMarkdownFences
      text={proposal({ do: "create", name: "This week", temporary: true })}
      cwd={undefined}
    />,
  );
  await expect.element(page.getByText("New temporary Space")).toBeVisible();
  expect(names()).toEqual(["Personal"]);

  await page.getByRole("button", { name: "Apply" }).click();
  expect(names()).toEqual(["Personal", "This week"]);
  await page.getByRole("button", { name: "Undo" }).click();
  expect(names()).toEqual(["Personal"]);

  await page.getByRole("button", { name: "Apply" }).click();
  useSidebarSpacesStore.getState().renameSpace("personal", "Home");
  await expect.element(page.getByText(/changed since/)).toBeVisible();
  expect(page.getByRole("button", { name: "Undo" }).query()).toBeNull();
  expect(names()).toEqual(["Home", "This week"]);
});

it("offers no box outside an agent's own message, such as in a pull request", async () => {
  using _ = spaces();
  await using _screen = await render(
    <ChatMarkdown text={proposal({ do: "delete", space: "Personal" })} cwd={undefined} />,
  );
  await expect.element(page.getByText("Here is the plan.")).toBeVisible();
  expect(page.getByRole("button", { name: "Apply" }).query()).toBeNull();
});

it("says why a proposal can't be applied", async () => {
  using _ = spaces();
  await using _screen = await render(
    <ChatMarkdown
      previewMarkdownFences
      text={proposal({ do: "edit", space: "Personal", add: { groups: ["gone"] } })}
      cwd={undefined}
    />,
  );
  await expect.element(page.getByText(/A group isn't loaded here/)).toBeVisible();
  await expect.element(page.getByRole("button", { name: "Apply" })).toBeDisabled();
});
