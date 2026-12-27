// Settings › My business (#428): the names and contact details that reports and invoices print. Only the approver
// changes them.

import { can } from "../../lib/whoIsIn";
import { Agreements } from "../papers/Agreements";
import { uses } from "../../lib/features";
import { useState, type FormEvent } from "react";
import { useAction, useLoad } from "../bookkeeping/useLoad";
import { loadBusiness, removeLogo, saveBusiness, saveLogo, type Business } from "./businessApi";
import { BundleBoxCard } from "./BundleBox";
import { BusinessGoals } from "./BusinessGoals";
import { BusinessLogo } from "./BusinessLogo";
import { DocumentFolders } from "./DocumentFolders";
import { EbayListingText } from "./EbayListingText";
import { ExpenseKinds } from "./ExpenseKinds";
import { HomeLinks } from "./HomeLinks";
import { MainColor } from "./MainColor";
import { NoteSubjects } from "./NoteSubjects";
import { OnSignInPage } from "./OnSignInPage";
import { Owners } from "./Owners";
import { PriceGroups } from "./PriceGroups";
import { SalesTaxCard } from "./SalesTaxCard";
import { Kinds } from "./Kinds";
import { SellingPlaces } from "./SellingPlaces";
import { ShowJobs } from "./ShowJobs";
import { Sports } from "./Sports";
import { STATES } from "./states";
import { UsualFees } from "./UsualFees";
import { TaxChanges } from "./TaxChanges";
import { TAX_CHOICES } from "./taxChoices";
import { WhatWeUse } from "./WhatWeUse";

const ZONES = [
  ["eastern", "Eastern"],
  ["central", "Central"],
  ["mountain", "Mountain"],
  ["arizona", "Arizona (no daylight time)"],
  ["pacific", "Pacific"],
  ["alaska", "Alaska"],
  ["hawaii", "Hawaii"],
];

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The questions on what the business is, with why each is asked: TYPE_CHOICES in backend services/business.py. */
const TYPE_QUESTIONS: {
  field: "legal_structure" | "tax_treatment";
  label: string;
  why: string;
  choices: [string, string][];
}[] = [
  {
    field: "legal_structure",
    label: "What the business is",
    why: "Printed in the package for your accountant.",
    choices: [
      ["individual", "I sell as myself, without an LLC"],
      ["llc", "LLC"],
      ["partnership", "Partnership without an LLC"],
      ["corporation", "Corporation"],
      ["other", "Something else"],
      ["not_sure", "I'm not sure"],
    ],
  },
  {
    field: "tax_treatment",
    label: "How it files its federal income taxes",
    why: "Decides which forms Tax time names, and whether it splits the profit between the owners. Two LLCs can file differently, so CARDLOT asks how yours already does. Not sure? Everything works, only the forms and the split wait.",
    choices: TAX_CHOICES,
  },
];
const OPEN_ANSWERS = ["", "other", "not_sure"];

const BOXES: ["legal_name" | "display_name" | "address" | "phone" | "email" | "serial_prefix", string, number][] = [
  ["legal_name", "Legal name (printed on reports)", 120],
  ["display_name", "Name to show (printed on invoices)", 120],
  ["address", "Address", 255],
  ["phone", "Phone", 40],
  ["email", "Email", 120],
  ["serial_prefix", "Card numbers start with (CL unless you change it, fixed once you have cards)", 5],
];

export function BusinessTab({ isApprover, say }: { isApprover: boolean; say: (text: string) => void }) {
  const business = useLoad(loadBusiness);
  if (!business.data) {
    return <section className="card set-card">{business.error || "Loading your business details…"}</section>;
  }
  return (
    <>
      <BusinessForm saved={business.data} isApprover={isApprover} say={say} reload={business.reload} />
      {isApprover ? <Owners say={say} /> : null}
      {isApprover && business.data.tax_treatment ? (
        <TaxChanges changes={business.data.tax_changes ?? []} say={say} reload={business.reload} />
      ) : null}
      <LogoCard name={business.data.logo_name} isApprover={isApprover} say={say} reload={business.reload} />
      {isApprover ? <OnSignInPage business={business.data} say={say} /> : null}
      {isApprover && uses("whatnot") ? <BundleBoxCard say={say} /> : null}
      {isApprover && uses("ebay") ? <EbayListingText say={say} /> : null}
      {isApprover ? <SellingPlaces say={say} reload={business.reload} /> : null}
      {isApprover ? <UsualFees say={say} reload={business.reload} /> : null}
      <SalesTaxCard isApprover={isApprover} say={say} />
      {can("goals") ? <BusinessGoals /> : null}
      {uses("todos") ? <NoteSubjects isApprover={isApprover} /> : null}
      {uses("in_person") && uses("todos") ? <ShowJobs isApprover={isApprover} say={say} /> : null}
      {can("set_up_books") ? <ExpenseKinds /> : null}
      {isApprover ? <WhatWeUse say={say} /> : null}
      {isApprover ? <Kinds saved={business.data.kinds ?? ["sports"]} say={say} reload={business.reload} /> : null}
      {isApprover ? (
        <Sports saved={business.data.sports ?? { hidden: [], added: [] }} say={say} reload={business.reload} />
      ) : null}
      {isApprover ? <DocumentFolders say={say} /> : null}
      {can("account") ? <Agreements /> : null}
      {isApprover ? <HomeLinks say={say} /> : null}
      {isApprover ? <MainColor saved={business.data.main_color} say={say} reload={business.reload} /> : null}
      {isApprover ? (
        <PriceGroups saved={business.data.price_group_tops ?? []} say={say} reload={business.reload} />
      ) : null}
    </>
  );
}

function LogoCard(props: {
  name: string | undefined;
  isApprover: boolean;
  say: (text: string) => void;
  reload: () => void;
}) {
  const change = useAction();
  const run = (action: () => Promise<unknown>, said: string) =>
    change.run(async () => {
      await action();
      props.say(said);
    }, props.reload);

  return (
    <section className="card set-card">
      <b>Logo (printed on invoices)</b>
      <BusinessLogo name={props.name} />
      {props.isApprover ? (
        <p>
          <input
            type="file"
            aria-label="Choose a logo"
            accept="image/png,image/jpeg,image/webp"
            disabled={change.busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void run(() => saveLogo(file), "Logo saved.");
              event.target.value = "";
            }}
          />
          {props.name ? (
            <button className="btn2" disabled={change.busy} onClick={() => void run(removeLogo, "Logo removed.")}>
              Remove logo
            </button>
          ) : null}
        </p>
      ) : null}
      {change.error ? (
        <div role="alert" className="set-error">
          {change.error}
        </div>
      ) : null}
    </section>
  );
}

function BusinessForm(props: {
  saved: Business;
  isApprover: boolean;
  say: (text: string) => void;
  reload: () => void;
}) {
  const [details, setDetails] = useState(props.saved);
  const save = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void save.run(async () => {
      setDetails(await saveBusiness(details));
      props.say("Saved. New reports and invoices use these.");
    }, props.reload);
  };

  return (
    <section className="card set-card">
      <form onSubmit={submit}>
        {BOXES.map(([key, label, longest]) => (
          <p key={key}>
            <label>
              <b>{label}</b>
              <br />
              <input
                className="in"
                value={details[key] ?? ""}
                maxLength={longest}
                disabled={!props.isApprover}
                onChange={(event) => setDetails({ ...details, [key]: event.target.value })}
              />
            </label>
          </p>
        ))}
        <p>
          <label>
            <b>State the business is in</b>
            <br />
            <select
              value={details.state || ""}
              disabled={!props.isApprover}
              onChange={(event) => setDetails({ ...details, state: event.target.value })}
            >
              <option value="">Pick one</option>
              {STATES.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
          </label>
        </p>
        <p>
          <label>
            <b>Time zone (decides what day it is for reminders and due dates)</b>
            <br />
            <select
              className="in"
              value={details.time_zone || "eastern"}
              disabled={!props.isApprover}
              onChange={(event) => setDetails({ ...details, time_zone: event.target.value })}
            >
              {ZONES.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </p>
        <p>
          <label>
            <b>First month of the business year (statements, profit split and year-end package follow it)</b>
            <br />
            <select
              className="in"
              value={details.first_month || 1}
              disabled={!props.isApprover || Boolean(props.saved.first_month_fixed_because)}
              onChange={(event) => setDetails({ ...details, first_month: Number(event.target.value) })}
            >
              {MONTHS.map((month, index) => (
                <option key={month} value={index + 1}>
                  {month}
                </option>
              ))}
            </select>
          </label>
          {props.saved.first_month_fixed_because ? (
            <span className="set-about"> {props.saved.first_month_fixed_because}</span>
          ) : null}
        </p>
        {TYPE_QUESTIONS.map(({ field, label, why, choices }) => {
          const fixed = OPEN_ANSWERS.includes(props.saved[field] ?? "") ? "" : props.saved.type_fixed_because;
          return (
            <p key={field}>
              <label>
                <b>{label}</b>
                <br />
                <select
                  className="in"
                  value={details[field] ?? ""}
                  disabled={!props.isApprover || Boolean(fixed)}
                  onChange={(event) => setDetails({ ...details, [field]: event.target.value })}
                >
                  {details[field] ? null : <option value="">Pick one</option>}
                  {choices.map(([key, words]) => (
                    <option key={key} value={key}>
                      {words}
                    </option>
                  ))}
                </select>
              </label>
              <span className="set-about"> {fixed || why}</span>
            </p>
          );
        })}
        {props.saved.bank_choices?.length ? (
          <p>
            <label>
              <b>Bank account the business uses</b>
              <br />
              <select
                className="in"
                value={details.bank_account_id || ""}
                disabled={!props.isApprover || Boolean(props.saved.bank_fixed_because)}
                onChange={(event) => setDetails({ ...details, bank_account_id: Number(event.target.value) })}
              >
                {details.bank_account_id ? null : <option value="">Pick one</option>}
                {props.saved.bank_choices.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </label>
            {props.saved.bank_fixed_because ? (
              <span className="set-about"> {props.saved.bank_fixed_because}</span>
            ) : null}
          </p>
        ) : null}
        <div className="set-about">
          {props.isApprover
            ? "Changing a name affects reports and invoices made from now on. The books stay as they are."
            : "Only the approver can change these."}
        </div>
        {props.isApprover ? (
          <button type="submit" className="btn" disabled={save.busy}>
            Save
          </button>
        ) : null}
        {save.error ? (
          <div role="alert" className="set-error">
            {save.error}
          </div>
        ) : null}
      </form>
    </section>
  );
}
