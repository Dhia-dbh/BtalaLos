"use client";

import { ListFilter, X } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { SEARCH_FIELDS, dateField, type FieldFilter, type SearchField } from "@/lib/application-search";
import { STATUSES } from "@/lib/status";

const describe = ({ field, value, to }: FieldFilter) => `${SEARCH_FIELDS[field]}: ${value}${to ? ` – ${to}` : ""}`;

/**
 * Filters on one field each, as chips in the toolbar; the one being added or
 * edited opens in a row of its own under it.
 */
export function SearchFilters({ filters, onChange }: { filters: FieldFilter[]; onChange: (filters: FieldFilter[]) => void }) {
  const [editing, setEditing] = useState<number | null>(null);
  const [draft, setDraft] = useState<FieldFilter>({ field: "company", value: "" });
  const edit = (index: number, filter: FieldFilter) => {
    setDraft(filter);
    setEditing(index);
  };

  return (
    <>
      {filters.map((filter, index) => (
        <span key={index} className="inline-flex h-9 items-center rounded-control border border-primary bg-selected text-control text-primary-text">
          <button type="button" aria-label={`Edit filter ${describe(filter)}`} className="h-full rounded-l-control pr-1 pl-3 font-medium" onClick={() => edit(index, filter)}>
            {describe(filter)}
          </button>
          <button
            type="button"
            aria-label={`Remove ${SEARCH_FIELDS[filter.field]} filter`}
            className="mr-0.5 grid size-8 place-items-center rounded-control hover:bg-hover"
            onClick={() => onChange(filters.filter((_, i) => i !== index))}
          >
            <X size={14} aria-hidden />
          </button>
        </span>
      ))}
      <Button variant="secondary" aria-expanded={editing === filters.length} onClick={() => edit(filters.length, { field: "company", value: "" })}>
        <ListFilter size={15} aria-hidden />
        Add filter
      </Button>
      {filters.length > 0 && (
        <Button
          variant="text"
          onClick={() => {
            onChange([]);
            setEditing(null);
          }}
        >
          Clear filters
        </Button>
      )}
      {editing !== null && (
        <form
          aria-label="Edit search filter"
          className="order-last flex basis-full flex-wrap items-end gap-3 rounded-card border border-line-card bg-card p-4"
          onSubmit={(event) => {
            event.preventDefault();
            const next = [...filters];
            next[editing] = draft;
            onChange(next);
            setEditing(null);
          }}
        >
          <Select label="Field" value={draft.field} onChange={(event) => setDraft({ field: event.target.value as SearchField, value: "" })} className="w-48">
            {Object.entries(SEARCH_FIELDS).map(([field, label]) => (
              <option key={field} value={field}>
                {label}
              </option>
            ))}
          </Select>
          {draft.field === "status" ? (
            <Select label="Value" value={draft.value} onChange={(event) => setDraft({ ...draft, value: event.target.value })} className="w-48">
              <option value="">Any status</option>
              {STATUSES.map((status) => (
                <option key={status.value} value={status.value}>
                  {status.label}
                </option>
              ))}
            </Select>
          ) : (
            <Input
              label={dateField(draft.field) ? "From" : "Value"}
              type={dateField(draft.field) ? "date" : "text"}
              value={draft.value}
              onChange={(event) => setDraft({ ...draft, value: event.target.value })}
              className="w-56"
            />
          )}
          {dateField(draft.field) && (
            <Input label="To" type="date" min={draft.value} value={draft.to ?? ""} onChange={(event) => setDraft({ ...draft, to: event.target.value })} className="w-56" />
          )}
          <div className="flex items-center gap-4 pb-1">
            <Button type="submit" size="sm">
              Apply filter
            </Button>
            <Button variant="text" size="sm" onClick={() => setEditing(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </>
  );
}
