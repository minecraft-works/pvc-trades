Feature: Trade chains
  As a trader
  I want to see sequences of trades that turn what I have into more
  So that I can grow my emeralds step by step, also through other items and currencies

  @chains
  Scenario: The Chains tab finds a chain that no flip covers and adds it to the cart
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the exchange rates dialog
    Then the chain search should finish with "1 chain from 64 Emerald"
    And the chain should end with "3 trades to 20 Emerald" for "10 Emerald profit", "×1.2"
    And the chain should go through "Iron Mine ×10, Forge ×10, Gold Bank ×20"
    When I add the chain to the cart
    Then the cart badge should show 40

  @chains @route
  Scenario: The route keeps a chain's order until I ask for the shortest route
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the exchange rates dialog
    And I add the chain to the cart
    And I close the exchange rates dialog
    And I open the navigate tab
    Then the route should visit "Iron Mine, Forge, Gold Bank"
    And the route should say "Stops 1–3 come first, in trade order."
    When I ask for the shortest route
    Then the route should visit "Forge, Gold Bank, Iron Mine"
    And the route should keep no order

  @chains
  Scenario: A chain search starts from what I have
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the exchange rates dialog
    And I search chains from 5 "Emerald"
    Then the chain search should finish with "1 chain from 5 Emerald"
    And the chain should end with "3 trades to 10 Emerald" for "5 Emerald profit", "×2"
