Feature: Buy in bulk
  As a builder
  I want to say how many of an item I need
  So that the app picks the cheapest shops and fills my cart for the route

  Background:
    Given shops sell golden carrots in lots of different sizes, one with a full chest and one for cobblestone, and elytras with and without Mending

  @bulk
  Scenario: Plan two stacks from the Buying field and put the plan in the cart
    When I search for "Golden carrot" in the want field
    And I open "Buy in bulk" from the Buying field
    Then the bulk buy dialog is titled "Golden carrot"
    And the bulk dialog offers no choice of items
    And the bulk buy units are "Items, Stacks, Shulkers" with "Stacks" chosen
    When I tap "More" in the bulk buy dialog
    Then the bulk buy amount is 2 stacks, "= 128 items"
    And the plan buys from "Carrot shop 1" for "2 Emerald block", "2 × 1 · gets 64"
    And the plan buys from "Carrot shop 2" for "36 Emerald", "4 × 9 · gets 64"
    And the plan says "2 offers skipped" because of "Skipped: 1 paid in goods, not currency, 1 full chest"
    And the bulk buy footer reads "128 Golden carrot · 2 shops" for "6 Emerald block"
    When I add the plan to the cart
    Then the cart holds the trade "32 Golden carrot for 1 Emerald block" 2 times
    And the cart holds the trade "16 Golden carrot for 9 Emerald" 4 times
    And the bulk buy dialog should be closed

  @bulk
  Scenario: The bulk buttons show only while their field has results
    Then the Buying field offers no bulk button
    And the Paying field offers no bulk button
    When I search for "Golden carrot" in the want field
    Then the Buying field offers "Buy a bulk amount of Golden carrot"
    And the Paying field offers no bulk button
    When I search for "Nothing like this" in the want field
    Then the Buying field offers no bulk button

  @bulk
  Scenario: Ask for more than is for sale, typed in items
    When I search for "Golden carrot" in the want field
    And I open "Buy in bulk" from the Buying field
    And I choose the unit "Items" with the arrow keys
    And I type 500 as the bulk buy amount
    Then the bulk buy warns "Only 224 for sale right now"
    And the bulk buy footer reads "224 Golden carrot · 2 shops" for "12 Emerald block"
    And a screen reader hears "224 Golden carrot from 2 shops: 12 Emerald block. Only 224 for sale right now"
    And the page should have no accessibility violations

  @bulk
  Scenario: Pick one of the items a search finds
    When I search for "elytra" in the want field
    And I open "Buy in bulk" from the Buying field
    Then the bulk dialog offers the items "Elytra, 2 offers; Elytra Mending · Unb III, 1 offer" with the first chosen
    And the bulk dialog takes the full height, like Opportunities
    And the item chips wrap rather than scroll
    And the plan buys from "Elytra shop 5" for "20 Emerald block", "1 × 20"
    When I choose the item "Elytra Mending · Unb III, 1 offer" with the arrow keys
    Then the bulk dialog is titled "Elytra" with "Mending · Unb III"
    And the plan buys from "Elytra shop 7" for "40 Emerald block", "1 × 40"
    When I view the dialog on a phone 300 pixels wide
    Then the item chips wrap rather than scroll
    And the bulk dialog takes the full height, like Opportunities
    When I add the plan to the cart
    Then the cart holds the trade "1 Elytra for 40 Emerald block" 1 time

  # The amount, which takes the focus, comes before the items: opening never
  # scrolls the planner past them (dialog-design skill: the focus on opening)
  @bulk
  Scenario: With many items to choose from, the planner opens at its top, the chosen item and the amount in view
    Given shops sell ninety kinds of enchanted diamond swords
    When I search for "diamond sword" in the want field
    And I open "Buy in bulk" from the Buying field
    Then the bulk dialog opens at its top, the chosen item and the amount in view

  @bulk @map
  Scenario: Show a shop of the plan on the map and go on with the plan
    When I search for "Golden carrot" in the want field
    And I open "Buy in bulk" from the Buying field
    And I show the plan's shop "Carrot shop 1" on the map
    Then the map should show the shop "Carrot shop 1" by "Farmer 1"
    When I go back in the browser
    Then the Map view should be closed
    And the bulk buy dialog is titled "Golden carrot"
    When I add the plan to the cart
    Then the cart holds the trade "32 Golden carrot for 1 Emerald block" 2 times

  # The search lists the struck-through offer (ADR-038), so the Buying field
  # offers the planner: it must say why it has nothing to plan
  @bulk @full-chest @error
  Scenario: Say so when the only offer's chest is full, and add nothing
    Given the only shop selling "Golden apple" has its chest full
    When I search for "Golden apple" in the want field
    And I open "Buy in bulk" from the Buying field
    Then the plan says "Nobody has Golden apple for sale right now."
    And the plan says "1 offer skipped" because of "Skipped: 1 full chest"
    And the bulk dialog cannot add anything to the cart

  # The Buying field's bulk button sits between the two search fields, where Tab
  # does not stop on purpose: from Buying, Tab goes straight to Paying, and
  # Shift+Tab from Paying straight back (app/search-setup.ts
  # getSearchFieldTabTarget; "Tab from the want field goes straight to the give
  # field" in search-and-filter.feature). The bulk button is a pointer's.
  @bulk @keyboard
  Scenario: Tab from the Buying field goes straight to Paying, past its bulk button, and Shift+Tab straight back
    When I search for "Golden carrot" in the want field
    Then the Buying field offers "Buy a bulk amount of Golden carrot"
    When I press "Tab" in the want field
    Then the give field should be focused
    When I press "Shift+Tab"
    Then the want field should be focused

  # Once open, the planner is the keyboard's: the amount typed, Add to cart by
  # Tab and Enter, and the focus back where it was when the planner opened: a
  # button in a search field leaves the focus in the field (app/search-setup.ts)
  # 3 stacks: Carrot shop 1's 2 lots of 32, then 8 of Carrot shop 2's lots of 16
  @bulk @keyboard
  Scenario: Once open, the bulk planner is used by keyboard, and the focus comes back to the Buying field
    When I search for "Golden carrot" in the want field
    And I open "Buy in bulk" from the Buying field
    Then the bulk amount field has the focus
    When I type 3 over the bulk amount
    Then the bulk buy amount is 3 stacks, "= 192 items"
    And the bulk buy footer reads "192 Golden carrot · 2 shops" for "10 Emerald block"
    When I tab to the bulk dialog's "Add to cart" and press Enter
    Then the cart holds the trade "32 Golden carrot for 1 Emerald block" 2 times
    And the cart holds the trade "16 Golden carrot for 9 Emerald" 8 times
    And the bulk buy dialog should be closed
    And the want field should be focused

  # The first item is chosen at first: only the tap picks the Mending elytra
  @bulk @touch
  Scenario: On a touch screen an item is picked and the plan added with taps, on controls made for a finger
    When I search for "elytra" in the want field
    And I tap the Buying field's bulk button
    Then the bulk amount field does not have the focus
    And the bulk dialog's item chips and its "Add to cart" button should be at least 44 pixels tall
    When I tap the item "Elytra Mending · Unb III, 1 offer" in the bulk dialog
    Then the plan buys from "Elytra shop 7" for "40 Emerald block", "1 × 40"
    When I tap the bulk dialog's "Add to cart" button
    Then the cart holds the trade "1 Elytra for 40 Emerald block" 1 time
    And the bulk buy dialog should be closed
