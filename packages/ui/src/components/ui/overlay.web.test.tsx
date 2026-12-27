// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";
import { AlertDialog, AlertDialogContent, AlertDialogTitle } from "./alert-dialog.web";
import { Dialog, DialogContent, DialogTitle } from "./dialog.web";
import { Drawer, DrawerContent, DrawerTitle } from "./drawer.web";
import { Sheet, SheetContent, SheetTitle } from "./sheet.web";

afterEach(cleanup);

it.each([
  ["dialog", Dialog, DialogContent, DialogTitle],
  ["alert-dialog", AlertDialog, AlertDialogContent, AlertDialogTitle],
  ["sheet", Sheet, SheetContent, SheetTitle],
  ["drawer", Drawer, DrawerContent, DrawerTitle],
] as const)("%s dims the page without blur", (slot, Root, Content, Title) => {
  render(
    <Root open>
      <Content aria-describedby={undefined}>
        <Title>Title</Title>
      </Content>
    </Root>,
  );
  const overlay = document.querySelector(`[data-slot="${slot}-overlay"]`);
  expect(overlay?.className).toMatch(/bg-alpha-black-10/);
  expect(overlay?.className).not.toMatch(/blur/);
});
