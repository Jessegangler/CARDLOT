"""What the front desk tells a business with each request (#443). Only the desk can reach a business, and it takes every
one of these out of what comes from a browser, so a business may believe them."""

from __future__ import annotations

DESK_ONLY = "x-cardlot-desk"  # what all of them start with
FROM_DESK = "x-cardlot-desk"  # the desk itself asks, not a person
PERSON = "x-cardlot-desk-person"  # who is signed in: User.desk_key
SUPPORT = "x-cardlot-desk-support"  # instead of a person: support, as this business named them when they came in
PASSWORD_AT = "x-cardlot-desk-password-at"  # when they last typed their password, in seconds since 1970
SECOND_STEP = "x-cardlot-desk-second-step"  # YES when they have one
MORE_BUSINESSES = "x-cardlot-desk-more"  # YES when they can switch to another business, or make one
YES = "yes"
