Feature: Flip finder
  As a trader
  I want to see where I can buy an item cheaply and sell it to another shop for more
  So that I can make a profit, planned with the existing cart and route

  @flips
  Scenario: The Flips dialog lists a profitable round trip and adds it to the cart
    Given the app is loaded with a profitable flip between two players
    When I open the Flips dialog
    Then I should see 1 flip
    And the flip should be for "Iron ingot" with a profit of "+10 Emerald"
    And step 1 of the flip should read "Buy 160 Iron ingot at Iron Mine" with "− 10 Emerald"
    And step 2 of the flip should read "Sell them at Smithy" with "+ 20 Emerald"
    When I add the flip to the cart
    Then the cart badge should show 30
    And the cart should list the shops "Iron Mine" and "Smithy"

  @flips
  Scenario: The same flip at three pairs of shops is one card, and "+ Cart" adds the nearest pair
    Given the app is loaded with the same flip at three pairs of shops
    When I open the Flips dialog
    Then I should see 1 flip
    And the flip should be for "Iron ingot" with a profit of "+10 Emerald"
    And the flip should show "×3" for "3 shop pairs with the same deal"
    And the flip's footer should read "300 blocks apart · nearest of 3"
    And the flip's "+ Cart" button should say "Adds the nearest pair"
    When I add the flip to the cart
    Then the cart badge should show 30
    And the cart should list the shops "Iron Mine" and "Smithy"

  @flips @hide
  Scenario: Flips leave out the shops I hid
    Given the app is loaded with a profitable flip between two players
    When I right-click the "Iron ingot" trade
    And I choose "Hide all shops of Ann" from the context menu
    Then I should see the message "Hidden: all shops of Ann"
    When I open the Flips dialog
    Then I should see 0 flips
