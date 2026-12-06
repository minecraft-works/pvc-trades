Feature: Sell in bulk
  As a player with a chest full of something
  I want to say how many of it I have
  So that the app finds the shops that pay the most for it and fills my cart for the route

  Background:
    Given shops buy diamonds for emeralds, one with a full chest and one that wants dirt too

  @bulk
  Scenario: Sell two stacks from the Paying field and put the sales in the cart
    When I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    Then the bulk sell dialog is titled "Diamond"
    And the bulk dialog offers no choice of items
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
  Scenario: Say what is left when the buyers run out
    When I search for "diamond" in the give field
    And I open "Sell in bulk" from the Paying field
    And I choose the unit "Items" with the arrow keys
    And I type 200 as the bulk buy amount
    Then the bulk buy warns "No buyer for 60 left"
    And the bulk buy footer reads "Sell 140 Diamond · 2 shops" for "+ 128 Emerald block + 8 Emerald"
    And a screen reader hears "Sell 140 Diamond to 2 shops for 128 Emerald block + 8 Emerald. No buyer for 60 left"
    And the page should have no accessibility violations
