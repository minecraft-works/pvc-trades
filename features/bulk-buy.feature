Feature: Buy in bulk
  As a builder
  I want to say how many of an item I need
  So that the app picks the cheapest shops and fills my cart for the route

  Background:
    Given shops sell golden carrots in lots of different sizes, one of them with a full chest
    When I search for "Golden carrot" in the want field
    And I press "Escape"

  @bulk
  Scenario: Plan two stacks and put the plan in the cart
    When I right-click the first trade
    And I choose "Buy in bulk…" from the context menu
    And I plan to buy 2 stacks
    Then the plan buys "128 Golden carrot from 2 trades."
    And the plan makes the trade "32 Golden carrot for 1 Emerald block" 2 times
    And the plan makes the trade "16 Golden carrot for 9 Emerald" 4 times
    And the plan leaves out 1 offer because its chest is full
    And the plan costs "6 Emerald block" in total
    When I add the whole plan to the cart
    Then the cart holds the trade "32 Golden carrot for 1 Emerald block" 2 times
    And the cart holds the trade "16 Golden carrot for 9 Emerald" 4 times
    And the bulk buy dialog should be closed
