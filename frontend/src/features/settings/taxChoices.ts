/** How a business can file its federal income taxes: TAX_TREATMENTS in backend services/business.py. */
export const TAX_CHOICES: [string, string][] = [
  ["owners_return", "On the owner's own tax return"],
  ["partnership", "As a partnership (Form 1065)"],
  ["s_corporation", "As an S corporation (Form 1120-S)"],
  ["c_corporation", "As a C corporation (Form 1120)"],
  ["other", "Something else"],
  ["not_sure", "I'm not sure"],
];
