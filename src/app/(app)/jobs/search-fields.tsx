"use client";

import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import type { Country } from "@/lib/job-search/countries";
import { POSTED_WITHIN, RADII_KM, type JobSource, type RadiusKm, type SearchQuery } from "@/lib/job-search/search";
import { SOURCE_INFO, sourceCovers } from "@/lib/job-search/sources";

// A search's fields, as Find jobs asks them (E14-6) and Settings → Job agent
// saves its search (E16-7).

export type SearchFieldErrors = { keywords?: string; country?: string };

/** Why `source` can't search the country, in words, or undefined. */
export function uncoveredCountry(source: JobSource | null, query: SearchQuery, countries: readonly Country[]): string | undefined {
  if (!source || !query.country || sourceCovers(source, query.country)) return undefined;
  const name = countries.find((country) => country.code === query.country)?.name ?? query.country.toUpperCase();
  return `${SOURCE_INFO[source].name} doesn't list jobs in ${name}.`;
}

/** What, Where, Country, Within and Posted, for a grid; Remote only is RemoteOnlyField. Without `radius`, Within is left to RadiusField elsewhere. */
export function SearchFields({
  value,
  onChange,
  source,
  countries,
  errors = {},
  onBlur,
  allowAllCountries = false,
  radius = true,
}: {
  value: SearchQuery;
  onChange: (patch: Partial<SearchQuery>) => void;
  source: JobSource | null;
  countries: readonly Country[];
  errors?: SearchFieldErrors;
  allowAllCountries?: boolean;
  /** For text fields that save once typing is done. */
  onBlur?: () => void;
  /** Whether Within is among the fields. */
  radius?: boolean;
}) {
  const uncovered = uncoveredCountry(source, value, countries);
  return (
    <>
      <Input
        label="What"
        className="sm:col-span-2 lg:col-span-1"
        name="keywords"
        autoComplete="off"
        value={value.keywords}
        placeholder="Job title, skill or company…"
        error={errors.keywords}
        onChange={(event) => onChange({ keywords: event.target.value })}
        onBlur={onBlur}
      />
      <Input label="Where" name="place" autoComplete="address-level2" value={value.place} placeholder={source === "FREEHIRE" ? "City…" : "City or region…"} onChange={(event) => onChange({ place: event.target.value })} onBlur={onBlur} />
      <Select label="Country" value={value.country} error={errors.country ?? uncovered} onChange={(event) => onChange({ country: event.target.value })}>
        <option value="">{allowAllCountries ? "All countries (Freehire)" : "Choose a country"}</option>
        {countries.map((country) => (
          <option key={country.code} value={country.code}>
            {country.name}
          </option>
        ))}
      </Select>
      {radius && <RadiusField value={value} onChange={onChange} source={source} />}
      <Select label="Posted" value={value.postedWithin} onChange={(event) => onChange({ postedWithin: event.target.value as SearchQuery["postedWithin"] })}>
        {POSTED_WITHIN.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </>
  );
}

/** "Within": the radius around Where, for sources that take one. */
export function RadiusField({ value, onChange, source }: { value: SearchQuery; onChange: (patch: Partial<SearchQuery>) => void; source: JobSource | null }) {
  return (
    <Select
      label="Within"
      value={String(value.radiusKm)}
      disabled={source === "FREEHIRE" || !value.place.trim()}
      hint={source === "FREEHIRE" ? "Freehire searches cities without a radius" : value.place.trim() ? undefined : "Add a place first"}
      onChange={(event) => onChange({ radiusKm: Number(event.target.value) as RadiusKm })}
    >
      {RADII_KM.map((km) => (
        <option key={km} value={km}>
          {km} km
        </option>
      ))}
    </Select>
  );
}

/** "Remote only", with what it means on Adzuna, which has no such filter. */
export function RemoteOnlyField({ value, onChange, source }: { value: SearchQuery; onChange: (patch: Partial<SearchQuery>) => void; source: JobSource | null }) {
  return (
    <Checkbox
      label="Remote only"
      checked={value.remoteOnly}
      onChange={(event) => onChange({ remoteOnly: event.target.checked })}
      hint={source === "ADZUNA" && value.remoteOnly ? "Adzuna has no remote filter, so this adds “remote” to your search." : undefined}
    />
  );
}
