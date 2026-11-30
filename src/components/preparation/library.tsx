"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowDown, ArrowUp, Check, FileUp, Pencil, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { IconButton, iconButtonClassName } from "@/components/ui/icon-button";
import { Tooltip } from "@/components/ui/tooltip";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { toast } from "@/components/toast";
import { type BundleItem, type Project } from "@/lib/preparation/types";
import { preparationRequest } from "./client";

export type LibraryData = {
  project: Project;
  profiles: { id: string; name: string; version: number; items: unknown }[];
  documents: {
    id: string;
    name: string;
    versions: { id: string; version: number; pages: number }[];
  }[];
};
export function PreparationLibrary({
  initial,
  inSettings = false,
}: {
  initial: LibraryData;
  inSettings?: boolean;
}) {
  const [data, setData] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [profileId, setProfileId] = useState("");
  const [name, setName] = useState("");
  const [clonedFrom, setClonedFrom] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [documentName, setDocumentName] = useState("");
  const [items, setItems] = useState<BundleItem[]>([
    { role: "cv" },
    { role: "letter" },
  ]);
  const refresh = async () => {
    const response = await fetch("/api/preparation/library");
    if (!response.ok) throw new Error("Could not refresh the library.");
    setData(await response.json());
  };
  const work = async (task: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      await task();
      await refresh();
      toast("Saved.");
    } catch (error) {
      toast((error as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const selected = data.profiles.find((profile) => profile.id === profileId);
  return (
    <div
      className={`flex max-w-5xl flex-col gap-7 ${inSettings ? "" : "px-6 pb-16 sm:px-10"}`}
    >
      <p className="max-w-prose text-sm text-muted">
        Choose the PDFs and their order for each job profile. The generated CV
        and cover letter are combined with your supporting documents.{" "}
        <Link href="/new/latex" className="underline">
          Create a LaTeX application
        </Link>
        .
      </p>
      <Card className="flex flex-col gap-4">
        <h2 className="font-display text-section">Supporting documents</h2>
        <p className="text-sm text-muted">
          Upload PDFs once. Replacements create a new version; earlier packages
          keep their original files.
        </p>
        <form
          className="grid gap-x-3 gap-y-[7px] sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]"
          onSubmit={(event) => {
            event.preventDefault();
            const form = new FormData(event.currentTarget);
            void work(async () => {
              const response = await fetch("/api/preparation/upload", {
                method: "POST",
                body: form,
              });
              if (!response.ok) throw new Error((await response.json()).error);
            });
          }}
        >
          <Input className="min-w-0 sm:row-span-3 sm:grid sm:grid-rows-subgrid" label="Document name" name="name" required maxLength={200} hint="Used in export filenames, without .pdf." />
          <Input
            className="min-w-0 sm:row-span-3 sm:grid sm:grid-rows-subgrid"
            label="PDF file"
            name="file"
            type="file"
            accept="application/pdf,.pdf"
            required
          />
          <Button type="submit" className="h-10 self-start sm:col-start-3 sm:row-start-2" disabled={busy}>
            Upload PDF
          </Button>
        </form>
        <ul className="grid grid-cols-[minmax(0,1fr)_auto_auto_auto_auto] gap-x-1.5 divide-y divide-line">
          {data.documents.map((document) => (
            <li
              key={document.id}
              className="col-span-5 grid grid-cols-subgrid items-center py-3"
            >
              {renaming === document.id ? (
                <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(event) => {
                  event.preventDefault();
                  void work(async () => {
                    await preparationRequest("rename-document", { id: document.id, name: documentName, previousName: document.name });
                    setRenaming(null);
                  });
                }}>
                  <Input
                    aria-label="New document name"
                    className="min-w-0 flex-1"
                    value={documentName}
                    required
                    maxLength={200}
                    autoFocus
                    disabled={busy}
                    onChange={(event) => setDocumentName(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape" && !busy) {
                        event.preventDefault();
                        setRenaming(null);
                      }
                    }}
                  />
                  <Button size="sm" type="submit" className="size-8 shrink-0 p-0" disabled={busy} aria-label="Confirm rename" title="Confirm rename">
                    <Check size={16} aria-hidden="true" />
                  </Button>
                  <Button size="sm" variant="secondary" className="size-8 shrink-0 p-0" disabled={busy} onClick={() => setRenaming(null)} aria-label="Cancel rename" title="Cancel rename">
                    <X size={16} aria-hidden="true" />
                  </Button>
                </form>
              ) : (
                <a href={`/api/artifacts/${document.versions[0].id}`} className="min-w-0 break-words underline">
                  {document.name}
                </a>
              )}
              <span className="px-2 text-meta text-muted">
                Version {document.versions[0].version} ·{" "}
                {document.versions[0].pages} pages
              </span>
              {/* The row's tools, as icons with tooltips: rename, replace the PDF, delete. */}
              {renaming === document.id ? <span /> : (
                <IconButton size="sm" variant="ghost" label={`Edit ${document.name}`} tooltip="Rename" icon={<Pencil size={16} aria-hidden />} disabled={busy} onClick={() => { setRenaming(document.id); setDocumentName(document.name); }} />
              )}
              <Tooltip label="Replace the PDF">
              <label className={iconButtonClassName("ghost", "sm", "cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-focus")}>
                <FileUp size={16} aria-hidden />
                <input
                  aria-label={`Replace ${document.name}`}
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  disabled={busy}
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (!file) return;
                    const form = new FormData();
                    form.set("name", document.name);
                    form.set("documentId", document.id);
                    form.set("version", String(document.versions[0].version));
                    form.set("file", file);
                    void work(async () => {
                      const response = await fetch("/api/preparation/upload", {
                        method: "POST",
                        body: form,
                      });
                      if (!response.ok)
                        throw new Error((await response.json()).error);
                    });
                    event.target.value = "";
                  }}
                />
              </label>
              </Tooltip>
              <IconButton
                size="sm"
                variant="ghost"
                label={`Delete ${document.name}`}
                tooltip="Delete"
                icon={<Trash2 size={16} aria-hidden />}
                className="hover:text-danger"
                disabled={busy}
                onClick={() =>
                  void work(() =>
                    preparationRequest("delete-document", { id: document.id }),
                  )
                }
              />
            </li>
          ))}
        </ul>
      </Card>
      <Card className="flex flex-col gap-4">
        <h2 className="font-display text-section">Job profiles</h2>
        <Select
          label="Edit a profile"
          value={profileId}
          onChange={(event) => {
            const id = event.target.value;
            setProfileId(id);
            setClonedFrom("");
            const profile = data.profiles.find((entry) => entry.id === id);
            setName(profile?.name ?? "");
            setItems(
              profile
                ? (profile.items as BundleItem[])
                : [{ role: "cv" }, { role: "letter" }],
            );
          }}
        >
          <option value="">New profile</option>
          {data.profiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </Select>
        {profileId && <Button variant="secondary" disabled={busy} onClick={() => {
          setItems(items.map((item) => ({ ...item })));
          setClonedFrom(name);
          setProfileId("");
          setName("");
        }}>Clone profile</Button>}
        {clonedFrom && <p role="status" className="text-sm text-muted">Cloning {clonedFrom}. Enter a new name, then edit the documents and their order before saving.</p>}
        <Input
          label="Profile name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="For example, PhD"
        />
        <ol className="flex flex-col gap-2">
          {items.map((item, index) => (
            <li key={index} className="flex flex-wrap items-center gap-2">
              <span className="w-5 text-meta text-muted">{index + 1}.</span>
              <Select
                aria-label={`Document ${index + 1}`}
                className="min-w-40 flex-1"
                value={item.role === "supporting" ? item.documentId : item.role}
                onChange={(event) =>
                  setItems(
                    items.map((entry, position) =>
                      position !== index
                        ? entry
                        : ["cv", "letter"].includes(event.target.value)
                          ? { role: event.target.value as "cv" | "letter" }
                          : {
                              role: "supporting",
                              documentId: event.target.value,
                            },
                    ),
                  )
                }
              >
                <option value="cv">CV</option>
                <option value="letter">Cover letter</option>
                {data.documents.map((document) => (
                  <option key={document.id} value={document.id}>
                    {document.name}
                  </option>
                ))}
              </Select>
              <Input
                label={`Document ${index + 1} export name`}
                className="min-w-40 flex-1"
                value={item.name ?? ""}
                placeholder={item.role === "cv" ? "CV" : item.role === "letter" ? "Cover letter" : data.documents.find((document) => document.id === item.documentId)?.name}
                hint="Without .pdf; leave blank to use the document's name."
                maxLength={200}
                onChange={(event) => setItems(items.map((entry, position) => {
                  if (position !== index) return entry;
                  const { name: _name, ...rest } = entry;
                  return event.target.value ? { ...rest, name: event.target.value } : rest;
                }))}
              />
              <Button
                size="sm"
                variant="secondary"
                aria-label={`Move document ${index + 1} up`}
                disabled={index === 0}
                onClick={() => {
                  const next = [...items];
                  [next[index - 1], next[index]] = [
                    next[index],
                    next[index - 1],
                  ];
                  setItems(next);
                }}
              >
                <ArrowUp size={14} aria-hidden />
              </Button>
              <Button
                size="sm"
                variant="secondary"
                aria-label={`Move document ${index + 1} down`}
                disabled={index === items.length - 1}
                onClick={() => {
                  const next = [...items];
                  [next[index + 1], next[index]] = [
                    next[index],
                    next[index + 1],
                  ];
                  setItems(next);
                }}
              >
                <ArrowDown size={14} aria-hidden />
              </Button>
              <Button
                size="sm"
                variant="text"
                onClick={() =>
                  setItems(items.filter((_, position) => position !== index))
                }
              >
                Remove
              </Button>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-3">
          <Button
            variant="secondary"
            onClick={() => setItems([...items, { role: "cv" }])}
          >
            Add document
          </Button>
          <Button
            disabled={busy || !name.trim()}
            onClick={() =>
              void work(() =>
                preparationRequest<{ id: string }>("profile", {
                  ...(profileId
                    ? { id: profileId, version: selected?.version }
                    : {}),
                  name,
                  items,
                }).then((saved) => { setProfileId(saved.id); setName(name.trim()); setClonedFrom(""); }),
              )
            }
          >
            Save profile
          </Button>
          {profileId && (
            <Button
              variant="text"
              disabled={busy}
              onClick={() =>
                void work(async () => {
                  await preparationRequest("delete-profile", { id: profileId });
                  setProfileId("");
                  setName("");
                  setItems([{ role: "cv" }, { role: "letter" }]);
                })
              }
            >
              Delete profile
            </Button>
          )}
        </div>
      </Card>
      <Link href="/settings?section=latex" className="text-sm underline">
        Configure your LaTeX project and default document mode in Settings
      </Link>
    </div>
  );
}
