Feature: Cheaper cart
  As a player who adds trades to the cart one by one
  I want the cart to tell me when the same items cost less elsewhere
  So that I can switch to the cheaper shops without searching again

  Background:
    Given two farms sell golden carrots, one for half the price of the other
    When I search for "Golden carrot" in the want field
    And I press "Escape"

  @cart @cheaper-cart
  Scenario: Switch to the cheaper cart, then undo it
    When I add the trade "64 Golden carrot for 64 Emerald" to the cart 2 times
    And I open the cart dialog
    Then the cart says "Cheaper cart: save 64 Emerald (−50 %)"
    When I review the cheaper cart
    Then the review suggests "Carrot farm 2" instead of "Carrot farm 1" for "128 Golden carrot"
    When I use the cheaper cart
    Then the cart holds the trade "64 Golden carrot for 32 Emerald" 2 times
    And the cart does not hold the trade "64 Golden carrot for 64 Emerald"
    And the cart dialog lists 1 trade
    And the cart says nothing about a cheaper cart
    When I undo the change
    Then the cart holds the trade "64 Golden carrot for 64 Emerald" 2 times
    And the cart does not hold the trade "64 Golden carrot for 32 Emerald"
    And the cart says "Cheaper cart: save 64 Emerald (−50 %)"

  @cart @cheaper-cart
  Scenario: No notice when the cart is already the cheapest
    When I add the trade "64 Golden carrot for 32 Emerald" to the cart 2 times
    And I open the cart dialog
    Then the cart says nothing about a cheaper cart
