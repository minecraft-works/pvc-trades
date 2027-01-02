Feature: Sell in bulk
  As a player with a chest full of something
  I want to say how many of it I have
  So that the app finds the shops that pay the most for it and fills my cart for the route

  Background:
    Given shops buy diamonds for emeralds, one with a full chest, one that wants dirt too, and others for inactivity tickets, gold, iron and netherite

  @bulk
  Scenario: Sell two stacks from the Paying field and put the sales in the cart
    When I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    Then the bulk sell dialog is titled "Diamond"
    And the bulk dialog offers no choice of items
    And the bulk dialog gets paid in "Emerald, 2 buyers"
    When I tap "More" in the bulk buy dialog
    Then the bulk buy amount is 2 stacks, "= 128 items"
    And the plan sells to "Diamond buyer 1" for "+ 40 Emerald block", "40 × 1"
    And the plan sells to "Diamond buyer 2" for "+ 704 Emerald", "88 × 8"
    And the plan says "2 offers skipped" because of "Skipped: 1 also want another item, 1 full chest"
    And the bulk buy footer reads "Sell 128 Diamond · 2 shops" for "+ 118 Emerald block + 2 Emerald"
    When I add the plan to the cart
    Then the cart holds the trade "1 Emerald block for 1 Diamond" 40 times
    And the cart holds the trade "8 Emerald for 1 Diamond" 88 times
    And the bulk buy dialog should be closed

  @bulk
  Scenario: Get paid in another currency, from the ones behind More
    When I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    Then the payout chips fit in one row, with more currencies and "Any currency" last
    When I show more currencies
    Then the payout chips are "Emerald, 2 buyers; Gold ingot, 1 buyer; Iron ingot, 1 buyer; Netherite ingot, 1 buyer; Inactivity ticket, 1 buyer; Any currency"
    When I choose to get paid in "Inactivity ticket, 1 buyer"
    Then the plan sells to "Diamond buyer 6" for "+ 30 Inactivity ticket", "30 × 1"
    And the bulk buy footer reads "Sell 30 Diamond · 1 shop" for "+ 30 Inactivity ticket"
    And the bulk buy warns "No buyer for 34 left"
    When I show fewer currencies
    Then the bulk dialog gets paid in "Inactivity ticket, 1 buyer"
    And the payout chips fit in one row, with more currencies and "Any currency" last
    When I show more currencies
    And I choose to get paid in "Emerald, 2 buyers"
    Then the plan sells to "Diamond buyer 1" for "+ 40 Emerald block", "40 × 1"
    And the bulk buy footer reads "Sell 64 Diamond · 2 shops" for "+ 61 Emerald block + 3 Emerald"

  # The footer is as tall for one currency as for several, or for nothing yet:
  # a summary keeps its lines (dialog-design skill)
  @bulk
  Scenario: The footer keeps its height while the plan changes
    When I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    And I view the dialog on a phone 300 pixels wide
    And I choose the unit "Items" with the arrow keys
    And I type 1 as the bulk buy amount
    And I note the bulk footer's height
    And I show more currencies
    And I choose to get paid in "Any currency"
    And I type 300 as the bulk buy amount
    Then the bulk footer is as tall as noted
    When I clear the bulk amount
    Then the bulk footer is as tall as noted

  @bulk
  Scenario: Say what is left when the buyers run out
    When I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    And I choose the unit "Items" with the arrow keys
    And I type 200 as the bulk buy amount
    Then the bulk buy warns "No buyer for 60 left"
    And the bulk buy footer reads "Sell 140 Diamond · 2 shops" for "+ 128 Emerald block + 8 Emerald"
    And a screen reader hears "Sell 140 Diamond to 2 shops for 128 Emerald block + 8 Emerald. No buyer for 60 left"
    And the page should have no accessibility violations

  @bulk @error
  Scenario: Say so when nobody buys the item, and add nothing
    When I search for "dirt" in the give field
    And I open "Sell in bulk" from the Paying field
    Then the bulk sell dialog is titled "Dirt"
    And the plan says "Nobody is buying Dirt right now."
    And the plan says "1 offer skipped" because of "Skipped: 1 also want another item"
    And the bulk dialog cannot add anything to the cart

  @bulk
  Scenario: Say how many buyers take at a time when I have fewer
    When I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    And I show more currencies
    And I choose to get paid in "Netherite ingot, 1 buyer"
    And I choose the unit "Items" with the arrow keys
    And I type 10 as the bulk buy amount
    Then the plan says "Buyers take at least 64 at a time."
    And the bulk dialog cannot add anything to the cart

  @bulk
  Scenario: The amount stops at the largest one the planner takes
    When I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    And I choose the unit "Items" with the arrow keys
    And I type 99999 as the bulk buy amount
    Then the bulk amount reads 9999 and cannot go higher
    And the bulk buy warns "No buyer for 9,859 left"

  @bulk @hide
  Scenario: Shops I hid are left out of the sale
    When I right-click the "Emerald block" trade
    And I choose "Hide this shop" from the context menu
    And I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    Then the bulk dialog gets paid in "Emerald, 1 buyer"
    When I tap "More" in the bulk buy dialog
    Then the plan sells to "Diamond buyer 2" for "+ 800 Emerald", "100 × 8"
    And the plan does not sell to "Diamond buyer 1"
    And the bulk buy warns "No buyer for 28 left"

  @bulk @keyboard @error
  Scenario: Set the amount by keyboard, and an empty amount asks for one
    When I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    Then the bulk amount field has the focus
    When I clear the bulk amount
    Then the plan says "How many do you have?"
    And the bulk dialog cannot add anything to the cart
    When I press Tab to leave the bulk amount
    Then the bulk buy amount is 1 stacks, "= 64 items"
    When I press Space on "More" in the bulk dialog
    Then the bulk buy amount is 2 stacks, "= 128 items"
    And the bulk buy footer reads "Sell 128 Diamond · 2 shops" for "+ 118 Emerald block + 2 Emerald"

  @bulk @touch
  Scenario: On a touch screen the amount is set with large buttons, without the keyboard
    When I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    Then the bulk amount field does not have the focus
    And the bulk amount buttons are at least 44 pixels tall
    When I tap the bulk amount's "More" button 2 times
    And I tap the bulk amount's "Fewer" button 1 time
    Then the bulk buy amount is 2 stacks, "= 128 items"
    And the plan sells to "Diamond buyer 1" for "+ 40 Emerald block", "40 × 1"

  @bulk @map
  Scenario: A buyer's shop shows on the map over the dialog
    When I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    And I show the plan's shop "Diamond buyer 2" on the map
    Then the shop map should show "Diamond buyer 2 by Farmer 2"

  @bulk @error
  Scenario: A planner that fails to load is told, and opens on the next try
    Given the code of "the bulk planner" fails to load
    When I search for "diamond" in the give field
    And I try to open "Sell in bulk" from the Paying field
    Then I should see the message "Couldn't load the bulk planner. Check your connection and try again."
    When the connection is back
    And I open "Sell in bulk" from the Paying field
    Then the bulk sell dialog is titled "Diamond"
