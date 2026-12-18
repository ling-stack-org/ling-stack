import { useId, useRef, useState, type ReactNode } from "react";
import { Maximize2, X } from "lucide-react";
import { Dialog, DialogClose, DialogContent, DialogTrigger } from "@ling-stack/ui-react";
import type { MessageBodyBlock, MessageInlineToken } from "@ling-stack/conversation-ui-core";
import { CopyActionButton } from "../feedback/CopyActionButton.js";

type TableBlock = Extract<MessageBodyBlock, { kind: "table" }>;

export interface MessageTableLabels {
  readonly copy: string;
  readonly copied: string;
  readonly failed: string;
  readonly expand: string;
  readonly close: string;
  readonly title: string;
}

const defaultLabels: MessageTableLabels = {
  copy: "Copy table", copied: "Copied", failed: "Copy failed", expand: "Expand table", close: "Close preview", title: "Table",
};

function cellText(tokens: readonly MessageInlineToken[]): string {
  return tokens.map(token => {
    switch (token.kind) {
      case "text":
      case "mention": return token.text;
      case "strong":
      case "emphasis":
      case "delete": return cellText(token.children);
      case "inline_code": return token.code;
      case "inline_math": return token.source;
      case "web_link": return token.label;
      case "local_file": return token.reference.label || token.reference.displayPath;
      case "line_break": return " ";
    }
  }).join("");
}

export function tableTsv(block: TableBlock): string {
  return block.rows.map(row => row.map(cell => {
    const text = cellText(cell).replace(/[\r\n\t]+/gu, " ");
    // Keep formula-like text inert when pasted into a spreadsheet, preserving signed numbers.
    return /^\s*[=+@-]/u.test(text) && !/^[+-]\d+(?:\.\d+)?$/u.test(text.trim()) ? "'" + text : text;
  }).join("\t")).join("\n");
}

export function MessageTable({ block, labels = defaultLabels, renderCell }: {
  readonly block: TableBlock;
  readonly labels?: MessageTableLabels;
  readonly renderCell: (tokens: readonly MessageInlineToken[]) => ReactNode;
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const title = useId();
  const copy = <CopyActionButton text={tableTsv(block)} label={labels.copy} copiedLabel={labels.copied}
    failedLabel={labels.failed} className="message-rich-icon-button" iconSize={14} />;
  const table = (
    <div className="message-body-table-scroll">
      <table className="message-body-table">
        <tbody>
          {block.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              {row.map((cell, cellIndex) => {
                const Cell = rowIndex === 0 ? "th" : "td";
                return <Cell key={cellIndex} style={{ textAlign: block.align[cellIndex] ?? undefined }}>{renderCell(cell)}</Cell>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <Dialog open={expanded} onOpenChange={setExpanded}>
      <div className="message-table-block">
        <div className="message-table-actions">
          {copy}
          <DialogTrigger asChild>
            <button ref={trigger} className="message-rich-icon-button" type="button" aria-label={labels.expand} title={labels.expand}>
              <Maximize2 size={14} aria-hidden="true" />
            </button>
          </DialogTrigger>
        </div>
        {table}
      </div>
      {expanded ? <DialogContent className="message-rich-dialog message-table-dialog" size="lg" aria-labelledby={title} aria-describedby={undefined}
        onOpenAutoFocus={event => {
          event.preventDefault();
          close.current?.focus({ preventScroll: true });
        }}
        onCloseAutoFocus={event => {
          event.preventDefault();
          trigger.current?.focus({ preventScroll: true });
        }}>
        <header>
          <strong id={title}>{labels.title}</strong>
          <span className="message-rich-dialog-actions">
            {copy}
            <DialogClose asChild>
              <button ref={close} className="message-rich-icon-button" type="button" aria-label={labels.close} title={labels.close}>
                <X size={15} aria-hidden="true" />
              </button>
            </DialogClose>
          </span>
        </header>
        {table}
      </DialogContent> : null}
    </Dialog>
  );
}
