Feature: Trade chains
  As a trader
  I want to see sequences of trades that turn what I have into more
  So that I can grow my emeralds step by step, also through other items and currencies

  @chains
  Scenario: The Chains tab finds the most profitable chain by itself and adds it to the cart
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the Flips dialog
    Then the chain search should finish with "1 chain, most profit first"
    And the chain should end with "Start with 100 Emerald · 3 trades to 450 Emerald" for "350 Emerald profit", "×4.5"
    And the chain should go through "Iron Mine ×100, Forge ×100, Gold Bank ×50"
    When I add the chain to the cart
    Then the cart badge should show 250

  @chains
  Scenario: Refresh searches again
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the Flips dialog
    And I search for chains again
    Then the chain search should finish with "1 chain, most profit first"
    And the chain should end with "Start with 100 Emerald · 3 trades to 450 Emerald" for "350 Emerald profit", "×4.5"

  @chains @route
  Scenario: The route keeps a chain's order until I ask for the shortest route
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the Flips dialog
    And I add the chain to the cart
    And I close the Flips dialog
    And I open the navigate tab
    Then the route should visit "Iron Mine, Forge, Gold Bank"
    And the route should say "Stops 1–3 come first, in trade order."
    When I ask for the shortest route
    Then the route should visit "Forge, Gold Bank, Iron Mine"
    And the route should keep no order
