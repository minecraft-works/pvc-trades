Feature: Trade chains
  As a trader
  I want to see sequences of trades that turn what I have into more
  So that I can grow my emeralds step by step, also through other items and currencies

  @chains
  Scenario: The Chains tab finds the most profitable chain by itself and adds it to the cart
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the Opportunities dialog
    Then the chain search should finish with "1 chain, most profit first"
    And the chain should show "3 trades · 900 blocks" for "350 Emerald profit", "×4.5"
    And the chain should go through "Iron Mine ×100, Forge ×100, Gold Bank ×50"
    When I add the chain to the cart
    Then the cart badge should show 250

  @chains
  Scenario: Refresh searches again
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the Opportunities dialog
    And I search for chains again
    Then the chain search should finish with "1 chain, most profit first"
    And the chain should show "3 trades · 900 blocks" for "350 Emerald profit", "×4.5"

  @chains @route
  Scenario: The route keeps a chain's order until I ask for the shortest route
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the Opportunities dialog
    And I add the chain to the cart
    And I close the Opportunities dialog
    And I open the navigate tab
    Then the route should visit "Iron Mine, Forge, Gold Bank"
    And the route should say "Stops 1–3 come first, in trade order."
    When I ask for the shortest route
    Then the route should visit "Forge, Gold Bank, Iron Mine"
    And the route should keep no order

  @chains @route
  Scenario: A static route keeps the order it had, chain or not
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the Opportunities dialog
    And I add the chain to the cart
    And I close the Opportunities dialog
    And I open the navigate tab
    And I choose the static route
    Then the route should visit "Iron Mine, Forge, Gold Bank"
    And the route should keep no order
    When I ask for the dynamic route
    Then the route should visit "Iron Mine, Forge, Gold Bank"
    And the route should say "Stops 1–3 come first, in trade order."

  @chains
  Scenario: Say so when no chain gains anything
    Given the app is loaded with a three-shop trade chain that loses emeralds
    When I open the Chains tab of the Opportunities dialog
    Then the chain search should finish with "No chain gains 2 diamonds or more right now."
    And no chain should be shown

  @chains
  Scenario: Chains start from the currencies players hold, ranked by profit
    Given the app is loaded with an iron chain from emeralds and a lapis chain from diamonds
    When I open the Chains tab of the Opportunities dialog
    Then the chain search should finish with "3 chains, most profit first"
    And the chains should be ranked by profit, most first
    And the first chain should start by handing over "Diamond" at "Lapis Mine"
    And the second chain should start by handing over "Emerald" at "Iron Mine"

  @chains @cart
  Scenario: A chain goes into the cart with each trade as often as the chain uses it
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the Opportunities dialog
    And I add the chain to the cart
    Then the cart holds the trade "16 Iron ingot for 1 Emerald" 100 times
    And the cart holds the trade "2 Gold ingot for 16 Iron ingot" 100 times
    And the cart holds the trade "1 Emerald block for 4 Gold ingot" 50 times
    When I close the Opportunities dialog
    And I open the Chains tab of the Opportunities dialog
    Then the chain should say it is in the cart

  @chains @hide
  Scenario: Chains leave out the shops I hid
    Given the app is loaded with a three-shop trade chain
    When I right-click the "Gold ingot" trade
    And I choose "Hide all shops of Ben" from the context menu
    Then I should see the message "Hidden: all shops of Ben"
    When I open the Chains tab of the Opportunities dialog
    Then the chain search should finish with "No chain gains 2 diamonds or more right now."

  @chains @map
  Scenario: A step's shop shows on the map
    Given the app is loaded with a three-shop trade chain
    When I open the Chains tab of the Opportunities dialog
    And I show the shop "Forge" of the chain on the map
    Then the shop map should show "Forge by Ben"

  @chains @error
  Scenario: The chains are still found when the background search cannot start
    Given the chain search cannot run in the background
    And the app is loaded with a three-shop trade chain
    When I open the Chains tab of the Opportunities dialog
    Then the chain search should finish with "1 chain, most profit first"
    And the chain should show "3 trades · 900 blocks" for "350 Emerald profit", "×4.5"

  @chains @error
  Scenario: The Opportunities dialog that fails to load is told, and open on the next try
    Given the code of "the Opportunities dialog" fails to load
    And the app is loaded with a three-shop trade chain
    When I try to open the Opportunities dialog
    Then I should see the message "Couldn't load the opportunities. Check your connection and try again."
    And the Opportunities dialog should not be open
    When the connection is back
    And I open the Chains tab of the Opportunities dialog
    Then the chain search should finish with "1 chain, most profit first"

  @chains @keyboard
  Scenario: The Chains tab and its cart button work by keyboard
    Given the app is loaded with a three-shop trade chain
    When I open the Opportunities dialog with the keyboard
    And I press the right arrow on the Round trips tab
    Then the Chains tab should be selected and focused
    And the chain search should finish with "1 chain, most profit first"
    When I press Enter on the chain's cart button
    Then the cart badge should show 250

  @chains @touch
  Scenario: On a touch screen a swipe goes to the chains, and a tap adds one
    Given the app is loaded with a three-shop trade chain
    When I tap the Opportunities button
    And I swipe left twice on the Opportunities dialog
    Then the Chains tab should be selected
    And the chain search should finish with "1 chain, most profit first"
    When I tap the chain's cart button
    Then the cart badge should show 250
