# @no-error: the Round trips tab has no failure of its own: the Opportunities dialog's code failing to load is chains.feature's "The Opportunities dialog that fails to load is told, and open on the next try", and no flip to offer is the "No flips right now" message the full-chest and hidden-shop outlines below check
@no-error
Feature: Flip finder
  As a trader
  I want to see where I can buy an item cheaply and sell it to another shop for more
  So that I can make a profit, planned with the existing cart and route

  @flips
  Scenario: The Opportunities dialog opens again on the tab and at the place I left it, as the help and the cart do
    Given the app is loaded with many profitable flips
    When I open the Round trips tab of the Opportunities dialog
    And I scroll the Round trips down
    And I close the Opportunities dialog
    And I open the Opportunities dialog
    Then the Round trips show where I left them

  # The panels are kept between openings: drawing them again adds no second handler
  @flips @map
  Scenario: Opened again and again, a step's shop opens one map, on that shop
    Given the app is loaded with many profitable flips
    When I open the Round trips tab of the Opportunities dialog
    And I close the Opportunities dialog
    And I open the Opportunities dialog
    And I close the Opportunities dialog
    And I open the Opportunities dialog
    And I count the history entries the page adds
    And I show the shop of step 1 of flip 3 on the map
    Then one map opened, on that shop

  @flips
  Scenario: The Round trips tab lists a profitable round trip and adds it to the cart
    Given the app is loaded with a profitable flip between two players
    When I open the Round trips tab of the Opportunities dialog
    Then I should see 1 flip
    And the Round trips tab should only hold the cards, without explanations
    And the flip's first line should read "+10 Emerald +100% + Cart"
    And step 1 of the flip should read "10 Emerald → 160 Iron ingot at Iron Mine"
    And step 2 of the flip should read "160 Iron ingot → 20 Emerald at Smithy"
    And step 1 of the flip should stress what you get, "160 Iron ingot"
    And step 2 of the flip should stress what you get, "20 Emerald"
    And the flip's distance should read "300 blocks apart"
    When I add the flip to the cart
    Then the cart badge should show 30
    And the cart should list the shops "Iron Mine" and "Smithy"

  @flips
  Scenario: Each step reads give → get, step 1 naming the item as the table does
    Given the app is loaded with a flip in a named shulker of emerald blocks
    When I open the Round trips tab of the Opportunities dialog
    Then I should see 1 flip
    And the flip's first line should read "+4 Diamond block +50% + Cart"
    And step 1 of the flip should read "8 Diamond block → 1,728 Emerald block “Nestor's Emeralds” at Spring Cleaning"
    And step 2 of the flip should read "1,728 Emerald block → 12 Diamond block at Money Talks"
    And step 2 of the flip should show the shop's trade "16 Emerald block → 1 Diamond, 108 times" in its tooltip

  @flips
  Scenario: The same flip at three pairs of shops is one card, and "+ Cart" adds the nearest pair
    Given the app is loaded with the same flip at three pairs of shops
    When I open the Round trips tab of the Opportunities dialog
    Then I should see 1 flip
    And the flip's first line should read "+10 Emerald +100% ×3 + Cart"
    And the flip should show "×3" for "3 shop pairs with the same deal"
    And the flip's distance should read "300 blocks apart · nearest of 3"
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
    When I open the Round trips tab of the Opportunities dialog
    Then I should see 0 flips

  # "✓ In cart" takes the place of "+ Cart": the focus stays on it
  @flips @keyboard
  Scenario: The Round trips tab and its cart button work by keyboard
    Given the app is loaded with a profitable flip between two players
    When I open the Opportunities dialog with the keyboard
    And I press the right arrow on the Bargains tab
    Then the Round trips tab should be selected and focused
    When I press Tab until the flip's cart button has the focus
    And I press "Enter"
    Then the cart badge should show 30
    And the flip's cart button should have the focus, reading "✓ In cart"

  @flips @touch
  Scenario: On a touch screen a swipe goes to the round trips, and a tap adds one on a button made for a finger
    Given the app is loaded with a profitable flip between two players
    When I tap the Opportunities button
    And I swipe left on the Opportunities dialog
    Then the Round trips tab should be selected
    And the flip's cart button should be at least 44 pixels tall
    When I tap the flip's cart button
    Then the cart badge should show 30

  # Iron Mine → Smithy is the only flip (Ann's own outlet doesn't count): it is
  # offered unless the excluded leg is left out
  @flips @full-chest
  Scenario Outline: A round trip through a shop whose chest is full is not offered
    Given the app is loaded with a profitable flip between two players, but the chest of "<shop>" is full
    When I open the Round trips tab of the Opportunities dialog
    Then I should see 0 flips
    And the Round trips tab should say "No flips right now. Check back after the next shop update."

    Examples:
      | shop      |
      | Iron Mine |
      | Smithy    |

  @flips @hide
  Scenario Outline: A round trip through the shops of an owner I hid on an earlier visit is not offered
    Given I hid all shops of "<owner>" on an earlier visit
    And the app is loaded with a profitable flip between two players
    When I open the Round trips tab of the Opportunities dialog
    Then I should see 0 flips
    And the Round trips tab should say "No flips right now. Check back after the next shop update."

    # Ann's Iron Mine is where the flip buys, Ben's Smithy where it sells
    Examples:
      | owner |
      | Ann   |
      | Ben   |
