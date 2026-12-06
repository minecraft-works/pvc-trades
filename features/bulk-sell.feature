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
