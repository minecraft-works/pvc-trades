Feature: Results map
  As a buyer comparing offers
  I want to see the shops of my search on the map, the admin shops apart from the players'
  So that I can pick the shops worth the walk and add their trades to the cart

  # One dot per shop of the results, the Nearby circle while that filter is on,
  # one world at a time (ADR-043)

  @results-map @map
  Scenario: The map shows one dot per shop of the results
    Given the app is loaded with mock shop data
    When I search for "diamond" in the want field
    And I open the results map
    Then the results map shows 2 shop dots
    And the map hides the floating dot legend
    And the results map offers the "Nether"

  @results-map @map
  Scenario: Where shops' dots would overlap the best deal shows stacked; its click zooms in enough to expand them all
    Given the app is loaded with elytra shops at spawn and one far away
    When I search for "elytra" in the want field
    And I open the results map
    Then the results map shows a dot for 4 shops
    And the results map shows the dot for 4 shops stacked, without a count
    And the results map shows 2 shop dots
    And the shop dots move with the map while it zooms
    When I click the dot for 4 shops
    Then the results map zooms in to expand the shops
    And a shop is selected on the Map view
    And the results map shows no grouped dot
    And the results map shows 4 shop dots
    And no shown shop dot covers another
    When I go back in the browser
    Then the results map stays at its zoom
    And the results map has no shop selected
    When I click the dot for 4 shops
    Then the results map zooms in to expand the shops
    When I click the shop "Upper Elytras" on the map
    Then the map should show the shop "Upper Elytras" by "Upper Elytras Owner"

  @results-map @map @touch
  Scenario: Tapping expanded shop dots switches the shop shown; a tap on the map's ground puts it away, and Back brings it back
    Given the app is loaded with elytra shops at spawn and one far away
    When I search for "elytra" in the want field
    And I open the results map
    And I zoom the results map in to 8 pixels a block on the dot for 4 shops
    And I tap the shop "East Elytras" on the map
    Then the map should show the shop "East Elytras" by "East Elytras Owner"
    When I tap the shop "Upper Elytras" on the map
    Then the map should show the shop "Upper Elytras" by "Upper Elytras Owner"
    When I tap the map where no shop is
    Then the results map has no shop selected
    When I go back in the browser
    Then the map should show the shop "Upper Elytras" by "Upper Elytras Owner"

  @results-map @map @players
  Scenario: The results map puts its shops above the players, in a colour of their own
    Given the app is loaded with mock shop data
    And there is a player "Alice" in the overworld at (50, 50)
    And there is a player "FarAwayPlayer" in the overworld at (50000, 50000)
    When I search for "diamond" in the want field
    And I open the results map with the players online
    Then the results map shows its shops above the player "Alice"
    And the results map colours the players "Alice" and "FarAwayPlayer" unlike its legend

  @results-map @map
  Scenario: A shop on the results map lists its matching trades in its context menu, ready for the cart
    Given the app is loaded with mock shop data
    When I search for "diamond" in the want field
    And I open the results map
    And I click the shop "Enchanted Items Shop" on the map
    Then the map should show the shop "Enchanted Items Shop" by "EnchantOwner"
    When I right-click the selected shop on the map
    Then the results map lists 2 matching trades
    When I add the first listed trade to the cart
    Then the cart badge should show 1

  @results-map @map @players
  Scenario: Clicking a row opens the in-page Map view focused on its shop and trade item
    Given the app is loaded with elytra shops at spawn and one far away
    And there is a player "Alice" in the overworld at (50, 50)
    And there is a player "FarAwayPlayer" in the overworld at (50000, 50000)
    When I search for "elytra" in the want field
    And I click the row of the shop at (3, 0) with the players online
    Then the map should show the shop "East Elytras" by "East Elytras Owner"
    And the results map is centred on the selected shop
    And the results map shows the trade item "Elytra" instead of the blue pin

  @results-map @map
  Scenario: A Nether row opens the in-page Map view in the Nether
    Given the app is loaded with mock shop data
    When I click on the distance cell of a nether shop
    Then the results map is centred on the selected shop
    And the map coordinates should start with "Nether: "

  @results-map @map
  Scenario: Every shop of the search is on the Map view across worlds
    Given the app is loaded with 300 overworld elytra shops and a dearer one in the Nether
    When I search for "elytra" in the want field
    And I open the results map
    Then the results map offers the "Nether"
    When I switch the results map to "Nether"
    Then the results map shows 1 shop dot
    And the results map offers the "Overworld"
    When I switch the results map to "Overworld"
    Then the results map offers the "Nether"

  @results-map @map @route
  Scenario: A route stop opens the in-page Map view in its world, whatever the search
    Given the app is loaded with mock shop data
    And I add a nether shop at (100, 50) to my cart
    When I search for "diamond" in the want field
    And I show the route stop "Blaze" on the map
    Then the results map is centred on the selected shop
    And the map coordinates should read "Nether: 100, 64, 50"

  @results-map @map @flips
  Scenario: A flip's shop opens the in-page Map view and Back returns to Opportunities
    Given the app is loaded with a profitable flip between two players
    When I open the Round trips tab of the Opportunities dialog
    And I show the flip's shop "Iron Mine" on the map
    Then the map should show the shop "Iron Mine" by "Ann"
    And the results map is centred on the selected shop

  @results-map @map @nearby
  Scenario: With Nearby on, the results map draws its circle and switches worlds
    Given the app is opened at "?near=spawn-1000" with mock shop data
    When I open the results map
    Then the results map shows 4 shop dots
    And the results map draws the Nearby circle
    When I switch the results map to "Nether (1)"
    Then the results map shows 1 shop dot

  # The shops' dots are no tab stops (hundreds of them): the keyboard reaches a
  # shop through its row (views.feature), and the map's own controls by Tab
  @results-map @map @keyboard
  Scenario: The keyboard reaches the results map's world button and switches worlds, the focus staying on it
    Given the app is loaded with 300 overworld elytra shops and a dearer one in the Nether
    When I search for "elytra" in the want field
    And I open the results map
    And I Tab to the results map's world button
    Then the results map's world button has the focus, offering the "Nether"
    When I press "Enter"
    Then the results map shows 1 shop dot
    And the results map's world button has the focus, offering the "Overworld"
    When I press "Space"
    Then the results map's world button has the focus, offering the "Nether"

  # The Map view's code is the maps chunk, prefetched after the data loads: when
  # it can't load, the tab tells so and the trades stay; the next try loads it
  @results-map @map @error
  Scenario: A Map view whose code fails to load is told, the trades stay, and the next try shows the map
    Given the code of the maps fails to load
    And the app is loaded with mock shop data
    And nobody is online on the map server
    When I search for "diamond" in the want field
    And I choose the "Map" tab
    Then I should see the message "Couldn't load the map. Check your connection and try again."
    And the trades show in the table
    When the connection is back
    And I open the results map
    Then the results map shows 2 shop dots

  @results-map @map
  Scenario: Off-screen and grouped shop dots are virtualized out of the DOM
    Given the app is loaded with 300 overworld elytra shops and a dearer one in the Nether
    When I search for "elytra" in the want field
    And I open the results map
    Then the map container should not carry the "--marker-scale" custom property
    And the map should attach fewer than 300 shop dot markers in the DOM
